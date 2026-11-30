use std::collections::HashMap;
use std::sync::Arc;
use vello::peniko::{Blob, FontData};

pub struct Face {
    pub weight: u16,
    pub data: FontData,
    glyphs: HashMap<u32, u32>,
}

impl Face {
    pub fn glyph(&self, cp: u32) -> u32 {
        self.glyphs.get(&cp).copied().unwrap_or(0)
    }
}

#[derive(Default)]
pub struct Fonts {
    faces: Vec<Face>,
}

impl Fonts {
    pub fn add(&mut self, weight: u16, bytes: Vec<u8>) -> Result<(), String> {
        use skrifa::MetadataProvider;
        let glyphs = {
            let font = skrifa::FontRef::new(&bytes).map_err(|e| format!("font {weight}: {e}"))?;
            font.charmap()
                .mappings()
                .map(|(cp, gid)| (cp, gid.to_u32()))
                .collect()
        };
        self.faces.retain(|f| f.weight != weight);
        self.faces.push(Face {
            weight,
            data: FontData::new(Blob::new(Arc::new(bytes)), 0),
            glyphs,
        });
        Ok(())
    }

    pub fn is_empty(&self) -> bool {
        self.faces.is_empty()
    }

    pub fn face(&self, weight: u16) -> Option<&Face> {
        self.faces
            .iter()
            .min_by_key(|f| (f.weight as i32 - weight as i32).abs())
    }
}
