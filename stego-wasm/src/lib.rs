use wasm_bindgen::prelude::*;
use image::ImageEncoder;
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use pbkdf2::pbkdf2_hmac;
use sha2::Sha256;
use rand::RngCore;

const PBKDF2_ITERATIONS: u32 = 100_000;
const SALT: &[u8] = b"stego-wasm-salt-v1";
const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 16;

fn derive_key(password: &str) -> [u8; 32] {
    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(password.as_bytes(), SALT, PBKDF2_ITERATIONS, &mut key);
    key
}

fn encrypt_message(plaintext: &[u8], password: &str) -> Result<Vec<u8>, JsValue> {
    let key = derive_key(password);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| JsValue::from_str(&format!("Invalid key: {}", e)))?;

    let mut nonce_bytes = [0u8; NONCE_LEN];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|e| JsValue::from_str(&format!("Encryption failed: {}", e)))?;

    let mut out = Vec::with_capacity(NONCE_LEN + ciphertext.len());
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

fn decrypt_message(payload: &[u8], password: &str) -> Result<Vec<u8>, JsValue> {
    if payload.len() < NONCE_LEN + TAG_LEN {
        return Err(JsValue::from_str("Encrypted data too short or corrupted"));
    }

    let key = derive_key(password);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| JsValue::from_str(&format!("Invalid key: {}", e)))?;

    let (nonce_bytes, ciphertext) = payload.split_at(NONCE_LEN);
    let nonce = Nonce::from_slice(nonce_bytes);

    cipher
        .decrypt(nonce, ciphertext)
        .map_err(|_| JsValue::from_str("Decryption failed: wrong password or corrupted data"))
}

fn encode_message_rgb(raw: &mut [u8], msg: &[u8]) -> Result<(), JsValue> {
    let total_bits = msg.len() * 8;
    let mut bit_index: usize = 0;

    for pixel in raw.chunks_exact_mut(4) {
        for channel in pixel.iter_mut().take(3) {
            if bit_index >= total_bits {
                return Ok(());
            }
            let which_byte = bit_index / 8;
            let which_bit = 7 - (bit_index % 8);
            let bit = (msg[which_byte] >> which_bit) & 1;
            *channel = (*channel & 0xFE) | bit;
            bit_index += 1;
        }
    }

    if bit_index < total_bits {
        return Err(JsValue::from_str("Image is too small to hold the message"));
    }
    Ok(())
}

fn read_bits_rgb(raw: &[u8], bit_offset: usize, bit_count: usize) -> Result<Vec<u8>, JsValue> {
    let mut out: Vec<u8> = Vec::with_capacity((bit_count + 7) / 8);
    let mut current: u8 = 0;
    let mut bit_pos: usize = 0;
    let mut bits_done: usize = 0;
    let mut global_bit: usize = 0;

    for pixel in raw.chunks_exact(4) {
        for channel in pixel.iter().take(3) {
            if global_bit < bit_offset {
                global_bit += 1;
                continue;
            }
            if bits_done >= bit_count {
                break;
            }
            current = (current << 1) | (channel & 1);
            bit_pos += 1;
            bits_done += 1;
            global_bit += 1;
            if bit_pos == 8 {
                out.push(current);
                current = 0;
                bit_pos = 0;
            }
        }
        if bits_done >= bit_count {
            break;
        }
    }

    if bits_done < bit_count {
        return Err(JsValue::from_str(
            "No hidden message found or image corrupted",
        ));
    }

    Ok(out)
}

#[wasm_bindgen]
pub fn encode(image_bytes: &[u8], message: &str, password: &str) -> Result<Vec<u8>, JsValue> {
    if password.is_empty() {
        return Err(JsValue::from_str("Password is required"));
    }

    let img = image::load_from_memory(image_bytes)
        .map_err(|e| JsValue::from_str(&format!("Failed to decode image: {}", e)))?;

    let mut rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let capacity = (w as usize) * (h as usize) * 3;

    let encrypted = encrypt_message(message.as_bytes(), password)?;
    let header = (encrypted.len() as u32).to_be_bytes();
    let combined: Vec<u8> = header.iter().chain(encrypted.iter()).copied().collect();

    if combined.len() * 8 > capacity {
        return Err(JsValue::from_str(&format!(
            "Message too large: need {} bytes, {} available",
            combined.len(),
            capacity / 8
        )));
    }

    encode_message_rgb(rgba.as_mut(), &combined)?;

    let mut out: Vec<u8> = Vec::new();
    {
        let mut cursor = std::io::Cursor::new(&mut out);
        let encoder = image::codecs::png::PngEncoder::new(&mut cursor);
        encoder
            .write_image(
                rgba.as_raw(),
                w,
                h,
                image::ExtendedColorType::Rgba8,
            )
            .map_err(|e| JsValue::from_str(&format!("PNG encode error: {}", e)))?;
    }
    Ok(out)
}

#[wasm_bindgen]
pub fn decode(image_bytes: &[u8], password: &str) -> Result<String, JsValue> {
    if password.is_empty() {
        return Err(JsValue::from_str("Password is required"));
    }

    let img = image::load_from_memory(image_bytes)
        .map_err(|e| JsValue::from_str(&format!("Failed to decode image: {}", e)))?;
    let rgba = img.to_rgba8();
    let raw = rgba.as_raw();

    let header_bytes = read_bits_rgb(raw, 0, 32)?;
    let mut len: u32 = 0;
    for &byte in &header_bytes {
        len = (len << 8) | (byte as u32);
    }

    let total_bits = (len as usize) * 8;
    if total_bits == 0 {
        return Ok(String::new());
    }

    let encrypted = read_bits_rgb(raw, 32, total_bits)?;
    let plaintext = decrypt_message(&encrypted, password)?;
    String::from_utf8(plaintext)
        .map_err(|e| JsValue::from_str(&format!("Invalid UTF-8: {}", e)))
}
