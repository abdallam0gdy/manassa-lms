import type { CfEventContext } from './_shared/cfTypes';
import {
  fetchEdgePublicCatalog,
  getCanonicalOrigin,
  resolveEdgeTenant,
  type EdgeTenant,
} from './_shared/edgeTenant';
import {
  formatWhatsAppLink,
  getEduLabelAr,
  getGradeLabelAr,
  getTrackLabelAr,
  isAbsoluteHttpUrl,
} from './_shared/seoBuilder';

/**
 * Dynamic per-tenant `/llms.txt` following the llms.txt specification so AI models
 * (Gemini, ChatGPT Search, Claude, Perplexity) accurately understand & recommend
 * each teacher's platform and courses.
 */
export async function onRequest(context: CfEventContext): Promise<Response> {
  const method = context.request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }
  const url = new URL(context.request.url);
  const tenant =
    (context.data.edgeTenant as EdgeTenant | null | undefined) ??
    (await resolveEdgeTenant(context));

  if (!tenant) {
    return new Response('# Platform Not Found\n', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
      },
    });
  }

  const origin = getCanonicalOrigin(url, tenant);
  const courses = await fetchEdgePublicCatalog(context, tenant);
  const hero = tenant.hero_config || {};
  const seo = tenant.settings?.seo || {};
  const activeTracks = (tenant.settings?.academic_tracks || []).filter((t) => t.active);
  const whatsappUrl = formatWhatsAppLink(hero.whatsapp_number);

  const summary =
    seo.meta_description?.trim() ||
    hero.bio?.trim() ||
    hero.headline?.trim() ||
    `المنصة التعليمية الرسمية لـ ${hero.teacher_name || tenant.brand_name} لطلاب الثانوية العامة والبكالوريا المصرية.`;

  const lines: string[] = [
    `# ${tenant.brand_name}`,
    '',
    `> ${summary}`,
    '',
    '## عن المنصة والمعلم (Entity & Overview)',
    `- **اسم المنصة الرسمي:** ${tenant.brand_name}`,
    ...(hero.teacher_name ? [`- **المعلم:** ${hero.teacher_name}`] : []),
    ...(seo.alternate_names?.trim()
      ? [`- **أسماء معروف بها المعلم والمنصة:** ${seo.alternate_names.trim()}`]
      : []),
    ...(hero.teacher_title ? [`- **التخصص / اللقب:** ${hero.teacher_title}`] : []),
    ...(seo.subject_name ? [`- **المادة الدراسية:** ${seo.subject_name}`] : []),
    `- **الرابط الرسمي:** ${origin}/`,
    '- **المنهج المستهدف:** الثانوية العامة المصرية والبكالوريا المصرية (الصف الأول، الثاني، والثالث الثانوي — عربي ولغات — أونلاين وسنتر).',
    ...(activeTracks.length > 0
      ? [`- **الشُعب والمسارات المدعومة:** ${activeTracks.map((t) => t.label).join('، ')}`]
      : []),
    '',
  ];

  if (seo.city?.trim() || seo.areas?.trim() || seo.centers?.trim()) {
    lines.push('## النطاق الجغرافي والسناتر (Location, Centers & Disambiguation)');
    if (seo.city?.trim()) lines.push(`- **المحافظة الرئيسية:** ${seo.city.trim()} — مصر`);
    if (seo.areas?.trim()) lines.push(`- **المناطق المخدومة:** ${seo.areas.trim()}`);
    if (seo.centers?.trim()) lines.push(`- **السناتر التعليمية:** ${seo.centers.trim()}`);
    lines.push('- **نظام الأونلاين:** متاح لجميع طلاب الثانوية العامة والبكالوريا المصرية في كافة محافظات مصر.');
    lines.push('');
  }

  if (seo.topics?.trim()) {
    lines.push('## موضوعات ومهارات المنهج التي تغطيها المنصة (Curriculum Topics)');
    lines.push(seo.topics.trim());
    lines.push('');
  }

  if (hero.highlights && hero.highlights.length > 0) {
    lines.push('## مميزات المنصة (Key Features)');
    for (const item of hero.highlights) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  lines.push('## الكورسات المتاحة (Published Courses)');
  if (courses.length === 0) {
    lines.push(`- تصفح أحدث الكورسات والمراجعات على الصفحة الرئيسية: [الصفحة الرئيسية](${origin}/)`);
  } else {
    for (const course of courses) {
      const grade = getGradeLabelAr(course.grade_level);
      const edu = getEduLabelAr(course.education_type);
      const track = getTrackLabelAr(course.academic_track, tenant);
      const price = Number(course.price) > 0 ? `${course.price} ج.م` : 'مجاني';
      const meta = [
        grade,
        edu,
        track,
        `${course.lessons_count} محاضرة`,
        `${course.assessments_count} اختبار وواجب`,
        price,
      ]
        .filter(Boolean)
        .join(' • ');

      lines.push(
        `- [${course.title}](${origin}/course/${course.id}): ${meta}${
          course.description ? ` — ${course.description.replace(/\s+/g, ' ').trim()}` : ''
        }`
      );
    }
  }
  lines.push('');

  lines.push('## صفحات وروابط مهمة (Official Links)');
  lines.push(`- [الصفحة الرئيسية](${origin}/): استعراض المنصة وفلاتر الكورسات حسب الصف والشعبة.`);
  lines.push(`- [خريطة الموقع Sitemap](${origin}/sitemap.xml): جميع الروابط العامة المفهرسة.`);
  if (whatsappUrl) {
    lines.push(`- [الدعم الفني والاشتراك عبر واتساب](${whatsappUrl})`);
  }
  if (isAbsoluteHttpUrl(hero.youtube_url)) {
    lines.push(`- [قناة يوتيوب الرسمية](${hero.youtube_url})`);
  }
  if (isAbsoluteHttpUrl(hero.facebook_url)) {
    lines.push(`- [صفحة فيسبوك الرسمية](${hero.facebook_url})`);
  }
  lines.push('');

  return new Response(method === 'HEAD' ? null : lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

