import { supabase } from '@/core/supabase';
import { generateUuid } from '@/core/security/deviceId';

/**
 * Scaffolded Supabase Storage PDF uploader behind `tenant.features.enable_pdf_upload`.
 * In Zero-Cost MVP UI, `enable_pdf_upload` defaults to `false` (teachers paste external Google Drive links),
 * while keeping full Supabase Storage upload ready when enabled for a tenant.
 */
export async function uploadCoursePdfToStorage(params: {
  file: File;
  tenantId: string;
  enablePdfUploadFlag: boolean;
}): Promise<string> {
  const { file, tenantId, enablePdfUploadFlag } = params;

  if (!enablePdfUploadFlag) {
    throw new Error('رفع ملفات PDF المباشر غير مفعل حالياً، يرجى استخدام رابط خارجي (Google Drive)');
  }

  if (file.type !== 'application/pdf') {
    throw new Error('يرجى اختيار ملف بصيغة PDF فقط');
  }

  const filePath = `${tenantId}/lessons/${generateUuid()}.pdf`;

  const { error } = await supabase.storage.from('course-pdfs').upload(filePath, file, {
    contentType: 'application/pdf',
    cacheControl: '86400',
    upsert: false,
  });

  if (error) {
    throw new Error(`تعذر رفع ملف المذكرة: ${error.message}`);
  }

  const { data } = supabase.storage.from('course-pdfs').getPublicUrl(filePath);
  return data.publicUrl;
}

