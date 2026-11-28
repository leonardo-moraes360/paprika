//! How the GPU backend copies vello's output onto the canvas surface.
//!
//! vello's fine stage writes its target with separated (straight) alpha: `fine.wgsl` divides the colour by alpha before
//! `textureStore`. The canvas is configured with `CompositeAlphaMode::PreMultiplied` and painted over the DOM with a transparent
//! base colour, so every pixel with partial coverage (the antialiased edge of a shape that lies over the empty canvas) must be
//! premultiplied on the way to the surface. Copied as is, the browser composites `rgb + (1 - a) * behind`: the edge comes out
//! brighter than the shape itself, a seam the vello_cpu backend (which hands straight alpha to `putImageData`) never shows.

use wgpu::{BlendComponent, BlendFactor, BlendOperation, BlendState, CompositeAlphaMode};

/// `rgb * a`, `a`: the blend that turns a straight-alpha source into a premultiplied one. The destination factor is zero, so
/// what the surface held before does not matter.
pub const PREMULTIPLY: BlendState = BlendState {
    color: BlendComponent {
        src_factor: BlendFactor::SrcAlpha,
        dst_factor: BlendFactor::Zero,
        operation: BlendOperation::Add,
    },
    alpha: BlendComponent::REPLACE,
};

/// The blend for the copy onto a surface with `mode`: premultiply when the compositor expects premultiplied colour.
pub fn present_blend(mode: CompositeAlphaMode) -> Option<BlendState> {
    match mode {
        CompositeAlphaMode::PreMultiplied => Some(PREMULTIPLY),
        _ => None,
    }
}

/// Applies a blend component to one channel, as the GPU does with a zero destination (for the tests).
#[cfg(test)]
fn apply(c: BlendComponent, src: f32, src_alpha: f32) -> f32 {
    let factor = match c.src_factor {
        BlendFactor::One => 1.0,
        BlendFactor::SrcAlpha => src_alpha,
        other => panic!("factor {other:?} not modelled"),
    };
    assert_eq!(c.dst_factor, BlendFactor::Zero);
    src * factor
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn premultiplied_surface_gets_premultiplied_colour() {
        let blend = present_blend(CompositeAlphaMode::PreMultiplied)
            .expect("a premultiplied surface needs the blend");
        // An edge pixel of an opaque red shape with 25 % coverage, as vello stores it: straight colour, partial alpha.
        let (rgb, a) = ([0.9, 0.22, 0.27], 0.25);
        let out: Vec<f32> = rgb.iter().map(|&c| apply(blend.color, c, a)).collect();
        assert_eq!(out, vec![0.9 * 0.25, 0.22 * 0.25, 0.27 * 0.25]);
        assert_eq!(apply(blend.alpha, a, a), a);
        // Composited over white by the browser (premultiplied over): between the shape and the background, never above both.
        for (o, c) in out.iter().zip(rgb) {
            let shown = o + (1.0 - a) * 1.0;
            assert!(shown <= 1.0 && shown >= c, "{shown} outside [{c}, 1]");
        }
    }

    #[test]
    fn opaque_pixels_are_unchanged() {
        let blend = PREMULTIPLY;
        for c in [0.0, 0.5, 1.0] {
            assert_eq!(apply(blend.color, c, 1.0), c);
        }
    }

    #[test]
    fn other_alpha_modes_copy_as_is() {
        for mode in [
            CompositeAlphaMode::Auto,
            CompositeAlphaMode::Opaque,
            CompositeAlphaMode::PostMultiplied,
            CompositeAlphaMode::Inherit,
        ] {
            assert_eq!(present_blend(mode), None);
        }
    }
}
