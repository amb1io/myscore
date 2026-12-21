//! Page-level C ABI around homr-rs for the MyScore browser worker.
//! homr-rs itself only exports encoder/decoder primitives; this crate runs
//! preprocess, segmentation, page analysis, transformer reading and MusicXML.

use homr_rs::decoder::Decoder;
use homr_rs::encoder::Encoder;
use homr_rs::page::{analyse_page, PageMasks};
use homr_rs::preprocess::{
    autocrop, bgr_to_gray, clahe, masks, merge_tiles, postprocess, resize_image, Bgr,
};
use homr_rs::relations::RelationModels;
use homr_rs::score::{page_xml, PageMapping};
use homr_rs::segnet::Segnet;
use homr_rs::staff_image::to_model_input;
use homr_rs::tokens::Vocab;
use std::cell::RefCell;

struct Engine {
    segnet: Option<Segnet>,
    encoder: Option<Encoder>,
    decoder: Option<Decoder>,
    relations: Option<RelationModels>,
}

impl Engine {
    fn new() -> Self {
        Self {
            segnet: None,
            encoder: None,
            decoder: None,
            relations: None,
        }
    }
}

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::new(Engine::new());
    static PIECES: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static RELATIONS: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static ERR: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn set_err(msg: impl AsRef<str>) {
    ERR.with(|e| {
        *e.borrow_mut() = msg.as_ref().as_bytes().to_vec();
    });
}

fn set_out(bytes: Vec<u8>) {
    OUT.with(|o| *o.borrow_mut() = bytes);
}

#[no_mangle]
pub extern "C" fn myscore_alloc(len: usize) -> *mut u8 {
    let mut buf = vec![0u8; len.max(1)];
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr` must come from `myscore_alloc` with the same `len`.
#[no_mangle]
pub unsafe extern "C" fn myscore_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() {
        return;
    }
    drop(Vec::from_raw_parts(ptr, len.max(1), len.max(1)));
}

fn load_bytes(ptr: *const u8, len: usize) -> Result<Vec<u8>, String> {
    if ptr.is_null() || len == 0 {
        return Err("empty model buffer".into());
    }
    Ok(unsafe { std::slice::from_raw_parts(ptr, len) }.to_vec())
}

/// # Safety
/// `ptr,len` must describe readable ONNX bytes.
#[no_mangle]
pub unsafe extern "C" fn myscore_load_segnet(ptr: *const u8, len: usize) -> u32 {
    match load_bytes(ptr, len).and_then(|b| Segnet::from_onnx(&b)) {
        Ok(net) => {
            ENGINE.with(|e| e.borrow_mut().segnet = Some(net));
            1
        }
        Err(err) => {
            set_err(err);
            0
        }
    }
}

/// # Safety
/// `ptr,len` must describe readable ONNX bytes.
#[no_mangle]
pub unsafe extern "C" fn myscore_load_encoder(ptr: *const u8, len: usize) -> u32 {
    match load_bytes(ptr, len).and_then(|b| Encoder::from_onnx(&b)) {
        Ok(model) => {
            ENGINE.with(|e| e.borrow_mut().encoder = Some(model));
            1
        }
        Err(err) => {
            set_err(err);
            0
        }
    }
}

/// # Safety
/// `ptr,len` must describe readable ONNX bytes.
#[no_mangle]
pub unsafe extern "C" fn myscore_load_decoder(ptr: *const u8, len: usize) -> u32 {
    match load_bytes(ptr, len).and_then(|b| Decoder::from_onnx(&b)) {
        Ok(model) => {
            ENGINE.with(|e| e.borrow_mut().decoder = Some(model));
            1
        }
        Err(err) => {
            set_err(err);
            0
        }
    }
}

/// # Safety
/// `ptr,len` must describe readable ONNX bytes.
#[no_mangle]
pub unsafe extern "C" fn myscore_load_pieces(ptr: *const u8, len: usize) -> u32 {
    match load_bytes(ptr, len) {
        Ok(bytes) => {
            PIECES.with(|p| *p.borrow_mut() = bytes);
            try_relations()
        }
        Err(err) => {
            set_err(err);
            0
        }
    }
}

/// # Safety
/// `ptr,len` must describe readable ONNX bytes.
#[no_mangle]
pub unsafe extern "C" fn myscore_load_relations(ptr: *const u8, len: usize) -> u32 {
    match load_bytes(ptr, len) {
        Ok(bytes) => {
            RELATIONS.with(|p| *p.borrow_mut() = bytes);
            try_relations()
        }
        Err(err) => {
            set_err(err);
            0
        }
    }
}

fn try_relations() -> u32 {
    let pieces = PIECES.with(|p| p.borrow().clone());
    let relations = RELATIONS.with(|p| p.borrow().clone());
    if pieces.is_empty() || relations.is_empty() {
        return 1;
    }
    match RelationModels::from_onnx(&pieces, &relations) {
        Ok(models) => {
            ENGINE.with(|e| e.borrow_mut().relations = Some(models));
            1
        }
        Err(err) => {
            set_err(err);
            0
        }
    }
}

/// Recognize a BGR page. Returns 1 on success and writes MusicXML to the output buffer.
/// # Safety
/// `ptr` must point to `w * h * 3` readable BGR bytes.
#[no_mangle]
pub unsafe extern "C" fn myscore_recognize(ptr: *const u8, w: usize, h: usize) -> u32 {
    match recognize(ptr, w, h) {
        Ok(xml) => {
            set_out(xml.into_bytes());
            set_err("");
            1
        }
        Err(err) => {
            set_out(Vec::new());
            set_err(err);
            0
        }
    }
}

fn recognize(ptr: *const u8, w: usize, h: usize) -> Result<String, String> {
    if ptr.is_null() || w == 0 || h == 0 {
        return Err("empty page".into());
    }
    let data = unsafe { std::slice::from_raw_parts(ptr, w * h * 3) }.to_vec();
    ENGINE.with(|engine| {
        let engine = engine.borrow();
        let segnet = engine.segnet.as_ref().ok_or("segnet is not loaded")?;
        let encoder = engine.encoder.as_ref().ok_or("encoder is not loaded")?;
        let decoder = engine.decoder.as_ref().ok_or("decoder is not loaded")?;
        let relations = engine.relations.as_ref().ok_or("staff relation models are not loaded")?;

        let (cropped, crop) = autocrop(&Bgr { w, h, data });
        let image = resize_image(&cropped);
        let mut gray = clahe(&bgr_to_gray(&image));
        let classes = segnet.segment(&gray)?;
        let merged = merge_tiles(&classes, gray.h, gray.w);
        let page_masks_raw = postprocess(masks(&merged, gray.h, gray.w), &mut gray);
        let page_masks = PageMasks {
            h: gray.h,
            w: gray.w,
            preprocessed: &gray.data,
            notehead: &page_masks_raw.notehead,
            symbols: &page_masks_raw.symbols,
            staff: &page_masks_raw.staff,
            clefs_keys: &page_masks_raw.clefs_keys,
            stem_rests: &page_masks_raw.stems_rest,
        };
        let multi = analyse_page(&page_masks, relations)?;
        let mapping = PageMapping {
            cropped: (cropped.h, cropped.w),
            preprocessed: (gray.h, gray.w),
            crop: (crop.0 as f64, crop.1 as f64),
        };
        let vocab = Vocab::default();
        page_xml(&multi, &gray, &mapping, &mut |canvas| {
            let context = encoder.encode(&to_model_input(canvas))?;
            let steps = decoder.generate(&context)?;
            Ok(steps.iter().filter_map(|s| s.symbol(&vocab)).collect())
        })
    })
}

#[no_mangle]
pub extern "C" fn myscore_out_ptr() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn myscore_out_len() -> usize {
    OUT.with(|o| o.borrow().len())
}

#[no_mangle]
pub extern "C" fn myscore_err_ptr() -> *const u8 {
    ERR.with(|e| e.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn myscore_err_len() -> usize {
    ERR.with(|e| e.borrow().len())
}
