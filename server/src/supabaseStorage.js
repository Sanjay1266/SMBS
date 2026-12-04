const crypto = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');

const BUCKET_NAME = 'product-images';

function isSupabaseStorageConfigured() {
  const url = String(process.env.SUPABASE_URL || '').trim();
  const secret = String(process.env.SUPABASE_SECRET_KEY || '').trim();
  return Boolean(url && secret && !secret.includes('•'));
}

function createSupabaseAdmin() {
  return createClient(
    String(process.env.SUPABASE_URL || '').trim(),
    String(process.env.SUPABASE_SECRET_KEY || '').trim(),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}

async function uploadProductImage({ filename, contentType, dataBase64 }) {
  if (!isSupabaseStorageConfigured()) {
    const err = new Error(
      'Supabase Storage is not configured yet. Add your SUPABASE_SECRET_KEY to .env first.'
    );
    err.status = 400;
    throw err;
  }

  const supabaseAdmin = createSupabaseAdmin();
  const { data: buckets } = await supabaseAdmin.storage.listBuckets();
  if (!buckets?.some((b) => b.name === BUCKET_NAME)) {
    await supabaseAdmin.storage.createBucket(BUCKET_NAME, { public: true });
  }

  const ext = (filename || 'image.png').split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'png';
  const objectPath = `products/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const cleanBase64 = String(dataBase64 || '').replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanBase64, 'base64');

  if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
    const err = new Error('Image must be non-empty and under 5 MB.');
    err.status = 400;
    throw err;
  }

  const { error } = await supabaseAdmin.storage.from(BUCKET_NAME).upload(objectPath, buffer, {
    contentType: contentType || 'image/png',
    upsert: false,
  });

  if (error) {
    const err = new Error(`Supabase Storage upload failed: ${error.message}`);
    err.status = 500;
    throw err;
  }

  const { data } = supabaseAdmin.storage.from(BUCKET_NAME).getPublicUrl(objectPath);
  return { url: data.publicUrl, path: objectPath };
}

module.exports = {
  isSupabaseStorageConfigured,
  uploadProductImage,
};
