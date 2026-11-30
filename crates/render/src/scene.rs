use vello::kurbo::{Affine, BezPath, Ellipse, Rect, RoundedRect, Shape};

pub const STRIDE: usize = 25;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Rect,
    Ellipse,
    PushClip,
    PopClip,
    Path,
    Text,
}

#[derive(Clone, Debug)]
pub struct PathData {
    pub path: BezPath,
    pub scale: f64,
    pub even_odd: bool,
    pub cap: vello::kurbo::Cap,
    pub join: vello::kurbo::Join,
}

#[derive(Clone, Debug, Default)]
pub struct TextData {
    pub weight: u16,
    pub size: f32,
    pub glyphs: Vec<(u32, f32, f32)>,
}

#[derive(Clone, Debug, Default)]
pub struct Scene {
    pub items: Vec<Item>,
    pub paths: Vec<PathData>,
    pub texts: Vec<TextData>,
}

#[derive(Clone, Copy, Debug)]
pub struct Item {
    pub path_index: usize,
    pub kind: Kind,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub radius: f64,
    pub rotation: f64,
    pub opacity: f32,
    pub fill: [f32; 4],
    pub stroke_width: f64,
    pub stroke: [f32; 4],
    pub shadow: Option<Shadow>,
}

#[derive(Clone, Copy, Debug)]
pub struct Shadow {
    pub dx: f64,
    pub dy: f64,
    pub blur: f64,
    pub spread: f64,
    pub color: [f32; 4],
}

impl Item {
    pub fn shadow_geometry(&self) -> Option<(Rect, f64, f64, [f32; 4])> {
        let s = self.shadow?;
        if s.color[3] <= 0.0 || matches!(self.kind, Kind::Path | Kind::PopClip | Kind::Text) {
            return None;
        }
        let r = Rect::new(
            s.dx - s.spread,
            s.dy - s.spread,
            s.dx + self.w + s.spread,
            s.dy + self.h + s.spread,
        );
        let base = if self.kind == Kind::Ellipse {
            self.w.min(self.h) / 2.0
        } else {
            self.radius
        };
        Some((
            r,
            (base + s.spread).max(0.0),
            (s.blur / 2.0).max(0.01),
            s.color,
        ))
    }

    pub fn path(&self) -> BezPath {
        let r = Rect::new(0.0, 0.0, self.w, self.h);
        match self.kind {
            Kind::Ellipse => Ellipse::from_rect(r).to_path(0.1),
            _ if self.radius > 0.0 => {
                RoundedRect::from_rect(r, self.radius.min(self.w.min(self.h) / 2.0)).to_path(0.1)
            }
            _ => r.to_path(0.1),
        }
    }

    pub fn transform(&self) -> Affine {
        let t = Affine::translate((self.x, self.y));
        if self.rotation == 0.0 {
            return t;
        }
        let c = (self.w / 2.0, self.h / 2.0);
        t * Affine::translate(c)
            * Affine::rotate(self.rotation.to_radians())
            * Affine::translate((-c.0, -c.1))
    }

    pub fn stroke_path(&self) -> Option<BezPath> {
        if self.stroke_width <= 0.0 || self.stroke[3] <= 0.0 {
            return None;
        }
        let i = self.stroke_width / 2.0;
        let inner = Item {
            x: 0.0,
            y: 0.0,
            w: (self.w - self.stroke_width).max(0.0),
            h: (self.h - self.stroke_width).max(0.0),
            radius: (self.radius - i).max(0.0),
            rotation: 0.0,
            ..*self
        };
        let mut p = inner.path();
        p.apply_affine(Affine::translate((i, i)));
        Some(p)
    }
}

pub fn parse(data: &[f32]) -> Vec<Item> {
    data.as_chunks::<STRIDE>()
        .0
        .iter()
        .map(|c| Item {
            kind: match c[0] as u32 {
                1 => Kind::Ellipse,
                2 => Kind::PushClip,
                3 => Kind::PopClip,
                4 => Kind::Path,
                5 => Kind::Text,
                _ => Kind::Rect,
            },
            path_index: if matches!(c[0] as u32, 4 | 5) {
                c[5] as usize
            } else {
                0
            },
            x: c[1] as f64,
            y: c[2] as f64,
            w: c[3] as f64,
            h: c[4] as f64,
            radius: if matches!(c[0] as u32, 4 | 5) {
                0.0
            } else {
                c[5] as f64
            },
            rotation: c[6] as f64,
            opacity: c[7],
            fill: [c[8], c[9], c[10], c[11] * c[7]],
            stroke_width: c[12] as f64,
            stroke: [c[13], c[14], c[15], c[16] * c[7]],
            shadow: (c[24] > 0.0).then(|| Shadow {
                dx: c[17] as f64,
                dy: c[18] as f64,
                blur: c[19] as f64,
                spread: c[20] as f64,
                color: [c[21], c[22], c[23], c[24] * c[7]],
            }),
        })
        .collect()
}

pub fn parse_paths(table: &str, items: &[Item]) -> Vec<PathData> {
    use vello::kurbo::{Cap, Join};
    let mut boxes = vec![None; table.lines().count()];
    for it in items.iter().filter(|i| i.kind == Kind::Path) {
        if let Some(b) = boxes.get_mut(it.path_index) {
            *b = Some((it.w, it.h));
        }
    }
    table
        .lines()
        .enumerate()
        .map(|(i, line)| {
            let (head, d) = line.split_once('|').unwrap_or(("", line));
            let f: Vec<&str> = head.split_whitespace().collect();
            let num = |k: usize| f.get(k).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
            let mut path = BezPath::from_svg(d).unwrap_or_default();
            let (vw, vh) = (num(2), num(3));
            let mut scale = 1.0;
            if let (true, Some((w, h))) = (vw > 0.0 && vh > 0.0, boxes[i]) {
                let s = (w / vw).min(h / vh);
                scale = s;
                let tx = (w - vw * s) / 2.0 - num(0) * s;
                let ty = (h - vh * s) / 2.0 - num(1) * s;
                path.apply_affine(Affine::new([s, 0.0, 0.0, s, tx, ty]));
            }
            PathData {
                path,
                scale,
                even_odd: f.get(4) == Some(&"evenodd"),
                cap: match f.get(5) {
                    Some(&"butt") => Cap::Butt,
                    Some(&"square") => Cap::Square,
                    _ => Cap::Round,
                },
                join: match f.get(6) {
                    Some(&"miter") => Join::Miter,
                    Some(&"bevel") => Join::Bevel,
                    _ => Join::Round,
                },
            }
        })
        .collect()
}

pub fn parse_texts(table: &str) -> Vec<TextData> {
    table
        .lines()
        .map(|line| {
            let mut groups = line.split('|');
            let head: Vec<f32> = groups
                .next()
                .unwrap_or("")
                .split_whitespace()
                .filter_map(|v| v.parse().ok())
                .collect();
            let mut glyphs = Vec::new();
            for g in groups {
                let nums: Vec<f32> = g
                    .split_whitespace()
                    .filter_map(|v| v.parse().ok())
                    .collect();
                let Some((&baseline, rest)) = nums.split_first() else {
                    continue;
                };
                for pair in rest.chunks_exact(2) {
                    glyphs.push((pair[0] as u32, pair[1], baseline));
                }
            }
            TextData {
                weight: head.first().copied().unwrap_or(400.0) as u16,
                size: head.get(1).copied().unwrap_or(16.0),
                glyphs,
            }
        })
        .collect()
}

impl Scene {
    pub fn parse(data: &[f32], paths: &str) -> Self {
        Self::parse_with_texts(data, paths, "")
    }

    pub fn parse_with_texts(data: &[f32], paths: &str, texts: &str) -> Self {
        let items = parse(data);
        let paths = parse_paths(paths, &items);
        let texts = parse_texts(texts);
        Self {
            items,
            paths,
            texts,
        }
    }
}

pub fn encode_gpu(scene: &mut vello::Scene, s: &Scene, fonts: &crate::text::Fonts, view: Affine) {
    use vello::{
        kurbo::Stroke,
        peniko::{Color, Fill},
    };
    for it in &s.items {
        let t = view * it.transform();
        match it.kind {
            Kind::Path => {
                let Some(p) = s.paths.get(it.path_index) else {
                    continue;
                };
                if it.fill[3] > 0.0 {
                    scene.fill(
                        if p.even_odd {
                            Fill::EvenOdd
                        } else {
                            Fill::NonZero
                        },
                        t,
                        Color::new(it.fill),
                        None,
                        &p.path,
                    );
                }
                if it.stroke_width > 0.0 && it.stroke[3] > 0.0 {
                    let st = Stroke::new(it.stroke_width * p.scale)
                        .with_caps(p.cap)
                        .with_join(p.join);
                    scene.stroke(&st, t, Color::new(it.stroke), None, &p.path);
                }
            }
            Kind::Text => {
                let Some(run) = s.texts.get(it.path_index) else {
                    continue;
                };
                let Some(face) = fonts.face(run.weight) else {
                    continue;
                };
                if it.fill[3] <= 0.0 {
                    continue;
                }
                scene
                    .draw_glyphs(&face.data)
                    .font_size(run.size)
                    .transform(t)
                    .hint(false)
                    .brush(Color::new(it.fill))
                    .draw(
                        Fill::NonZero,
                        run.glyphs.iter().map(|&(cp, x, y)| vello::Glyph {
                            id: face.glyph(cp),
                            x,
                            y,
                        }),
                    );
            }
            Kind::PopClip => scene.pop_layer(),
            Kind::PushClip => {
                paint_gpu(scene, it, t, Color::new);
                scene.push_clip_layer(Fill::NonZero, t, &it.path());
            }
            _ => paint_gpu(scene, it, t, Color::new),
        }
    }
}

fn paint_gpu(
    scene: &mut vello::Scene,
    it: &Item,
    t: Affine,
    color: fn([f32; 4]) -> vello::peniko::Color,
) {
    use vello::{kurbo::Stroke, peniko::Fill};
    if let Some((r, radius, std_dev, c)) = it.shadow_geometry() {
        scene.draw_blurred_rounded_rect(t, r, color(c), radius, std_dev);
    }
    if it.fill[3] > 0.0 {
        scene.fill(Fill::NonZero, t, color(it.fill), None, &it.path());
    }
    if let Some(p) = it.stroke_path() {
        scene.stroke(&Stroke::new(it.stroke_width), t, color(it.stroke), None, &p);
    }
}
