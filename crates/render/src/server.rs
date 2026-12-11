use crate::cpu::CpuRenderer;
use crate::scene::{Picture, STRIDE, Scene};
use crate::text::Fonts;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use tonic::{Request, Response, Status};
use vello::kurbo::Affine;
use vello::peniko::{Blob, FontData};

pub mod pb {
    tonic::include_proto!("render.v1");
}

use pb::render_service_server::RenderService;
use pb::{Format, LoadFontRequest, LoadFontResponse, RenderRequest, RenderResponse};

pub const MAX_SIDE: u32 = 16_384;
pub const MAX_PIXELS: u64 = 64 * 1024 * 1024;
pub const MAX_ITEMS: usize = 200_000;
pub const MAX_TABLE_LINES: usize = 100_000;
pub const MAX_IMAGES: usize = 4_096;
pub const MAX_FONTS: usize = 512;
pub const MAX_FONT_BYTES: usize = 32 * 1024 * 1024;

fn render_semaphore() -> &'static tokio::sync::Semaphore {
    static SEM: OnceLock<tokio::sync::Semaphore> = OnceLock::new();
    SEM.get_or_init(|| {
        let permits = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(2)
            .clamp(1, 4);
        tokio::sync::Semaphore::new(permits)
    })
}

const INTER: [(u16, &[u8]); 3] = [
    (
        400,
        include_bytes!("../../../server/internal/export/fonts/Inter-Regular.ttf"),
    ),
    (
        600,
        include_bytes!("../../../server/internal/export/fonts/Inter-SemiBold.ttf"),
    ),
    (
        700,
        include_bytes!("../../../server/internal/export/fonts/Inter-Bold.ttf"),
    ),
];

pub fn fonts() -> &'static Fonts {
    static FONTS: OnceLock<Fonts> = OnceLock::new();
    FONTS.get_or_init(|| {
        let mut fonts = Fonts::default();
        for (weight, bytes) in INTER {
            fonts
                .add(weight, bytes.to_vec())
                .expect("embedded Inter face");
        }
        fonts
    })
}

pub const FONT_CACHE_BYTES: usize = 256 * 1024 * 1024;
pub const MISSING_FONTS: &str = "fonts not loaded: ";

#[derive(Default)]
pub struct FontStore {
    fonts: HashMap<String, (FontData, usize, u64)>,
    bytes: usize,
    tick: u64,
}

impl FontStore {
    pub fn load(&mut self, id: &str, data: Vec<u8>, cap: usize) -> Result<(), String> {
        if id.is_empty() {
            return Err("font id is empty".into());
        }
        skrifa::FontRef::new(&data).map_err(|e| format!("font {id}: {e}"))?;
        self.tick += 1;
        if let Some(old) = self.fonts.remove(id) {
            self.bytes -= old.1;
        }
        let len = data.len();
        self.fonts.insert(
            id.to_string(),
            (FontData::new(Blob::new(Arc::new(data)), 0), len, self.tick),
        );
        self.bytes += len;
        while self.bytes > cap && self.fonts.len() > 1 {
            let oldest = self
                .fonts
                .iter()
                .filter(|(k, _)| k.as_str() != id)
                .min_by_key(|(_, v)| v.2)
                .map(|(k, _)| k.clone());
            let Some(k) = oldest else { break };
            if let Some(v) = self.fonts.remove(&k) {
                self.bytes -= v.1;
            }
        }
        Ok(())
    }

    pub fn resolve(&mut self, ids: &[String]) -> Result<Vec<FontData>, Vec<String>> {
        self.tick += 1;
        let tick = self.tick;
        let mut out = Vec::with_capacity(ids.len());
        let mut missing = Vec::new();
        for id in ids {
            match self.fonts.get_mut(id) {
                Some(v) => {
                    v.2 = tick;
                    out.push(v.0.clone());
                }
                None => missing.push(id.clone()),
            }
        }
        if missing.is_empty() {
            Ok(out)
        } else {
            Err(missing)
        }
    }
}

pub fn font_store() -> &'static Mutex<FontStore> {
    static STORE: OnceLock<Mutex<FontStore>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(FontStore::default()))
}

pub fn load_font(req: &LoadFontRequest) -> Result<LoadFontResponse, Status> {
    if req.id.len() > 256 {
        return Err(Status::invalid_argument("font id too long"));
    }
    if req.data.len() > MAX_FONT_BYTES {
        return Err(Status::invalid_argument(format!(
            "font data exceeds {MAX_FONT_BYTES} bytes"
        )));
    }
    font_store()
        .lock()
        .map_err(|_| Status::internal("font store poisoned"))?
        .load(&req.id, req.data.clone(), FONT_CACHE_BYTES)
        .map_err(Status::invalid_argument)?;
    Ok(LoadFontResponse {})
}

pub fn render(req: &RenderRequest) -> Result<RenderResponse, Status> {
    let (w, h) = (req.width, req.height);
    if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE {
        return Err(Status::invalid_argument(format!(
            "width and height must be between 1 and {MAX_SIDE} (got {w}x{h})"
        )));
    }
    if u64::from(w) * u64::from(h) > MAX_PIXELS {
        return Err(Status::invalid_argument(format!(
            "{w}x{h} is more than {MAX_PIXELS} pixels"
        )));
    }
    if !req.items.len().is_multiple_of(STRIDE) {
        return Err(Status::invalid_argument(format!(
            "items must be a multiple of {STRIDE} floats (got {})",
            req.items.len()
        )));
    }
    if req.items.len() / STRIDE > MAX_ITEMS {
        return Err(Status::invalid_argument(format!(
            "too many items (max {MAX_ITEMS})"
        )));
    }
    if !req.items.iter().all(|v| v.is_finite()) {
        return Err(Status::invalid_argument(
            "items must contain only finite numbers",
        ));
    }
    if !(req.zoom.is_finite() && req.zoom > 0.0) || !req.tx.is_finite() || !req.ty.is_finite() {
        return Err(Status::invalid_argument(
            "zoom must be positive and tx, ty finite",
        ));
    }
    let background = match req.background.as_slice() {
        [] => [0.0; 4],
        [r, g, b, a] if r.is_finite() && g.is_finite() && b.is_finite() && a.is_finite() => {
            [*r, *g, *b, *a]
        }
        [_, _, _, _] => {
            return Err(Status::invalid_argument(
                "background values must be finite",
            ));
        }
        other => {
            return Err(Status::invalid_argument(format!(
                "background must have 0 or 4 values (got {})",
                other.len()
            )));
        }
    };
    if req.images.len() > MAX_IMAGES {
        return Err(Status::invalid_argument(format!(
            "too many images (max {MAX_IMAGES})"
        )));
    }
    if req.fonts.len() > MAX_FONTS {
        return Err(Status::invalid_argument(format!(
            "too many fonts (max {MAX_FONTS})"
        )));
    }
    if req.paths.lines().count() > MAX_TABLE_LINES
        || req.texts.lines().count() > MAX_TABLE_LINES
        || req.gradients.lines().count() > MAX_TABLE_LINES
    {
        return Err(Status::invalid_argument(format!(
            "table exceeds {MAX_TABLE_LINES} entries"
        )));
    }
    let fonts_used = if req.fonts.is_empty() {
        Vec::new()
    } else {
        font_store()
            .lock()
            .map_err(|_| Status::internal("font store poisoned"))?
            .resolve(&req.fonts)
            .map_err(|missing| Status::not_found(format!("{MISSING_FONTS}{}", missing.join(","))))?
    };
    let mut scene = Scene::parse_tables(&req.items, &req.paths, &req.texts, &req.gradients);
    scene.fonts = fonts_used;
    scene.images = req
        .images
        .iter()
        .map(|i| Picture::from_rgba(i.width, i.height, i.rgba.clone()).map(std::sync::Arc::new))
        .collect();
    let mut renderer = CpuRenderer::new(w as u16, h as u16);
    let view = Affine::translate((req.tx, req.ty)) * Affine::scale(req.zoom);
    let format = Format::try_from(req.format).unwrap_or(Format::Unspecified);
    let (data, format) = match format {
        Format::Rgba => {
            let rgba = renderer.render(&scene, fonts(), view, background).to_vec();
            (rgba, Format::Rgba)
        }
        _ => {
            let rgba = renderer.render(&scene, fonts(), view, background);
            (encode_png(rgba, w, h)?, Format::Png)
        }
    };
    Ok(RenderResponse {
        data,
        width: w,
        height: h,
        format: format as i32,
        warnings: Vec::new(),
    })
}

fn encode_png(rgba: &[u8], w: u32, h: u32) -> Result<Vec<u8>, Status> {
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, w, h);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(png::Compression::Fast);
    let mut writer = enc
        .write_header()
        .map_err(|e| Status::internal(e.to_string()))?;
    writer
        .write_image_data(rgba)
        .map_err(|e| Status::internal(e.to_string()))?;
    writer
        .finish()
        .map_err(|e| Status::internal(e.to_string()))?;
    Ok(out)
}

#[derive(Default)]
pub struct Service;

#[tonic::async_trait]
impl RenderService for Service {
    async fn render(
        &self,
        request: Request<RenderRequest>,
    ) -> Result<Response<RenderResponse>, Status> {
        let _permit = render_semaphore()
            .acquire()
            .await
            .map_err(|_| Status::unavailable("renderer shutting down"))?;
        let req = request.into_inner();
        tokio::task::spawn_blocking(move || render(&req))
            .await
            .map_err(|e| Status::internal(e.to_string()))?
            .map(Response::new)
    }

    async fn load_font(
        &self,
        request: Request<LoadFontRequest>,
    ) -> Result<Response<LoadFontResponse>, Status> {
        let req = request.into_inner();
        tokio::task::spawn_blocking(move || load_font(&req))
            .await
            .map_err(|e| Status::internal(e.to_string()))?
            .map(Response::new)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(items: Vec<f32>, format: Format) -> RenderRequest {
        RenderRequest {
            items,
            paths: String::new(),
            width: 8,
            height: 8,
            tx: 0.0,
            ty: 0.0,
            zoom: 1.0,
            background: vec![1.0, 1.0, 1.0, 1.0],
            format: format as i32,
            texts: String::new(),
            gradients: String::new(),
            images: Vec::new(),
            fonts: Vec::new(),
        }
    }

    fn rect(x: f32, y: f32, w: f32, h: f32, fill: [f32; 4]) -> Vec<f32> {
        let mut it = vec![0.0; STRIDE];
        it[..12].copy_from_slice(&[
            0.0, x, y, w, h, 0.0, 0.0, 1.0, fill[0], fill[1], fill[2], fill[3],
        ]);
        it
    }

    #[test]
    fn paints_a_rect_as_rgba() {
        let res = render(&request(
            rect(0.0, 0.0, 4.0, 8.0, [1.0, 0.0, 0.0, 1.0]),
            Format::Rgba,
        ))
        .unwrap();
        assert_eq!(res.format, Format::Rgba as i32);
        assert_eq!(res.data.len(), 8 * 8 * 4);
        assert_eq!(&res.data[..4], &[255, 0, 0, 255]);
        let right = (8 * 4 - 1) * 4;
        assert_eq!(&res.data[right..right + 4], &[255, 255, 255, 255]);
    }

    #[test]
    fn paints_text_with_the_embedded_inter() {
        let mut items = vec![0.0; STRIDE];
        items[..12].copy_from_slice(&[5.0, 0.0, 0.0, 8.0, 8.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
        let mut req = request(items, Format::Rgba);
        req.texts = "700 16|7 73 0".to_string();
        let res = render(&req).unwrap();
        assert!(res.data.chunks(4).any(|p| p[0] < 128));
        req.texts.clear();
        let res = render(&req).unwrap();
        assert!(res.data.chunks(4).all(|p| p[0] == 255));
    }

    #[test]
    fn paints_shaped_glyphs_from_a_loaded_font() {
        let bold = INTER[2].1.to_vec();
        load_font(&LoadFontRequest {
            id: "test-bold".into(),
            data: bold,
        })
        .unwrap();
        let mut items = vec![0.0; STRIDE];
        items[..12].copy_from_slice(&[5.0, 0.0, 0.0, 8.0, 8.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
        let mut req = request(items, Format::Rgba);
        let gid = {
            use skrifa::MetadataProvider;
            skrifa::FontRef::new(INTER[2].1)
                .unwrap()
                .charmap()
                .map('I')
                .unwrap()
                .to_u32()
        };
        req.texts = format!("g 16|7 0 {gid} 0 7");
        req.fonts = vec!["test-bold".into()];
        let res = render(&req).unwrap();
        assert!(res.data.chunks(4).any(|p| p[0] < 128));
        req.fonts = vec!["nope".into(), "test-bold".into()];
        let err = render(&req).unwrap_err();
        assert_eq!(err.code(), tonic::Code::NotFound);
        assert_eq!(err.message(), "fonts not loaded: nope");
        assert_eq!(
            load_font(&LoadFontRequest {
                id: "bad".into(),
                data: b"nope".to_vec()
            })
            .unwrap_err()
            .code(),
            tonic::Code::InvalidArgument
        );
    }

    #[test]
    fn font_store_evicts_the_least_recently_used() {
        let mut store = FontStore::default();
        let a = INTER[0].1.to_vec();
        let size = a.len();
        store.load("a", a.clone(), size * 2 + 1).unwrap();
        store.load("b", a.clone(), size * 2 + 1).unwrap();
        store.resolve(&["a".into()]).unwrap();
        store.load("c", a, size * 2 + 1).unwrap();
        assert!(store.resolve(&["a".into(), "c".into()]).is_ok());
        assert_eq!(
            store.resolve(&["b".into()]).unwrap_err(),
            vec!["b".to_string()]
        );
    }

    #[test]
    fn encodes_png_by_default() {
        let res = render(&request(Vec::new(), Format::Unspecified)).unwrap();
        assert_eq!(res.format, Format::Png as i32);
        assert_eq!(&res.data[..8], b"\x89PNG\r\n\x1a\n");
    }

    #[test]
    fn rejects_bad_requests() {
        let mut req = request(vec![0.0; STRIDE - 1], Format::Rgba);
        assert_eq!(
            render(&req).unwrap_err().code(),
            tonic::Code::InvalidArgument
        );
        req.items.clear();
        req.width = 0;
        assert_eq!(
            render(&req).unwrap_err().code(),
            tonic::Code::InvalidArgument
        );
        req.width = 8;
        req.zoom = 0.0;
        assert_eq!(
            render(&req).unwrap_err().code(),
            tonic::Code::InvalidArgument
        );
        req.zoom = 1.0;
        req.background = vec![1.0];
        assert_eq!(
            render(&req).unwrap_err().code(),
            tonic::Code::InvalidArgument
        );
        req.background = vec![f32::NAN, 1.0, 1.0, 1.0];
        assert_eq!(
            render(&req).unwrap_err().code(),
            tonic::Code::InvalidArgument
        );
        req.background = vec![1.0, 1.0, 1.0, 1.0];
        let mut nan_item = vec![0.0; STRIDE];
        nan_item[1] = f32::INFINITY;
        req.items = nan_item;
        assert_eq!(
            render(&req).unwrap_err().code(),
            tonic::Code::InvalidArgument
        );
        req.items.clear();
        req.fonts = vec!["f".into(); MAX_FONTS + 1];
        assert_eq!(
            render(&req).unwrap_err().code(),
            tonic::Code::InvalidArgument
        );
    }

    #[test]
    fn tiny_dash_pattern_is_bounded() {
        let mut it = rect(0.0, 0.0, 1000.0, 1000.0, [0.0, 0.0, 0.0, 0.0]);
        it[12] = 2.0;
        it[16] = 1.0;
        it[29] = 1e-5;
        it[30] = 1e-5;
        let res = render(&request(it, Format::Rgba)).unwrap();
        assert_eq!(res.data.len(), 8 * 8 * 4);
    }
}
