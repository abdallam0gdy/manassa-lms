import type {
  EdgeCourseCatalogItem,
  EdgePublicCoursePreview,
  EdgeTenant,
} from './edgeTenant';

const GRADE_LABELS: Record<string, string> = {
  '1prep': 'الصف الأول الإعدادي',
  '2prep': 'الصف الثاني الإعدادي',
  '3prep': 'الصف الثالث الإعدادي',
  '1sec': 'الصف الأول الثانوي',
  '2sec': 'الصف الثاني الثانوي',
  '3sec': 'الصف الثالث الثانوي',
};

const EDU_LABELS: Record<string, string> = {
  arabic: 'ثانوي عربي',
  languages: 'مدارس اللغات',
};

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeJsonLdScript(data: Record<string, unknown>): string {
  const serialized = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return `<script type="application/ld+json">${serialized}</script>`;
}

export function getGradeLabelAr(grade: string | null | undefined): string {
  if (!grade) return 'المرحلة الثانوية';
  return GRADE_LABELS[grade] || grade;
}

export function getEduLabelAr(edu: string | null | undefined): string {
  if (!edu) return 'عربي ولغات';
  return EDU_LABELS[edu] || edu;
}

export function getTrackLabelAr(trackId: string | null | undefined, tenant: EdgeTenant): string | null {
  if (!trackId) return null;
  const match = (tenant.settings?.academic_tracks || []).find((t) => t.id === trackId);
  return match?.label || null;
}

export function formatWhatsAppLink(rawPhone: string | undefined): string | null {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.startsWith('0') ? `2${digits}` : digits}`;
}

export function isAbsoluteHttpUrl(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

export function sanitizeVerificationToken(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support teacher pasting either the raw token OR the full <meta ... content="..."> tag
  const metaMatch = trimmed.match(/content=["']([^"']+)["']/i);
  const token = (metaMatch ? metaMatch[1] : trimmed).trim();
  return /^[a-zA-Z0-9._-]{8,128}$/.test(token) ? token : null;
}

export function sanitizeClarityId(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support pasting either the raw project ID (e.g. zuscn2ofi0) or the full Clarity snippet
  const snippetMatch = trimmed.match(/["']script["']\s*,\s*["']([a-zA-Z0-9]{6,24})["']/);
  const candidate = (snippetMatch ? snippetMatch[1] : trimmed).trim();
  return /^[a-zA-Z0-9]{6,24}$/.test(candidate) ? candidate : null;
}

export function resolveOgImage(
  tenant: EdgeTenant,
  origin: string,
  courseThumbnail?: string | null
): string {
  const candidates = [
    courseThumbnail,
    tenant.settings?.seo?.og_image_url,
    tenant.hero_config?.teacher_photo_url,
    tenant.logo_url,
  ];
  for (const candidate of candidates) {
    if (isAbsoluteHttpUrl(candidate)) return candidate.trim();
  }
  return tenant.theme_key === 'shazly'
    ? `${origin}/og-shazly.png`
    : tenant.theme_key === 'elmourakh'
    ? `${origin}/og-elmourakh.jpg`
    : `${origin}/favicon.svg`;
}

export interface PageSeoPayload {
  title: string;
  description: string;
  ogTitle?: string;
  ogDescription?: string;
  canonicalUrl: string;
  robots: string;
  keywords?: string;
  ogType: 'website' | 'article';
  ogImage: string;
  siteName: string;
  googleSiteVerification: string | null;
  clarityProjectId?: string | null;
  jsonLd: Record<string, unknown> | null;
  srOnlyFallbackHtml: string | null;
  themeKey: string;
}

function clampSocialText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

function resolvePreferredSiteName(tenant: EdgeTenant): string {
  const seo = tenant.settings?.seo || {};
  const hero = tenant.hero_config || {};
  const metaTitle = seo.meta_title?.trim() || '';
  if (metaTitle.includes('|')) {
    const firstPart = metaTitle.split('|')[0].trim();
    if (firstPart.length >= 4 && firstPart.length <= 36) {
      return firstPart;
    }
  }
  const brand = (tenant.brand_name || '').trim();
  if (brand.length <= 32) {
    return brand;
  }
  if (hero.teacher_name?.trim()) {
    return `منصة ${hero.teacher_name.trim()}`;
  }
  return clampSocialText(brand, 32);
}

function splitListField(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[،,\n|]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function buildLandingSeoPayload(
  tenant: EdgeTenant,
  courses: EdgeCourseCatalogItem[],
  origin: string
): PageSeoPayload {
  const seo = tenant.settings?.seo || {};
  const hero = tenant.hero_config || {};

  const title =
    seo.meta_title?.trim() ||
    (hero.teacher_title
      ? `${tenant.brand_name} | ${hero.teacher_title}`
      : `${tenant.brand_name} — منصة الثانوية العامة والبكالوريا المصرية`);

  const description =
    seo.meta_description?.trim() ||
    hero.bio?.trim() ||
    hero.headline?.trim() ||
    `المنصة التعليمية الرسمية لـ ${hero.teacher_name || tenant.brand_name} لطلاب الثانوية العامة والبكالوريا المصرية — محاضرات مصورة عالية الجودة، امتحانات إلكترونية، واجبات، ومتابعة مستمرة.`;

  const alternateNames = splitListField(seo.alternate_names);
  const preferredSiteName = resolvePreferredSiteName(tenant);
  const websiteAlternateNames = Array.from(
    new Set(
      [tenant.brand_name, hero.teacher_name, ...alternateNames]
        .map((v) => (v || '').trim())
        .filter((v) => Boolean(v) && v !== preferredSiteName)
    )
  ).slice(0, 6);
  const areasList = splitListField(seo.areas);
  const centersList = splitListField(seo.centers);
  const topicsList = splitListField(seo.topics);

  const defaultKeywords = [
    tenant.brand_name,
    hero.teacher_name,
    ...alternateNames,
    seo.subject_name,
    seo.city,
    ...areasList,
    ...centersList,
    ...topicsList.slice(0, 12),
    'منصة تعليمية',
    'الثانوية العامة',
    'البكالوريا المصرية',
    'أولى ثانوي',
    'تانية ثانوي',
    'تالتة ثانوي',
    'دروس أونلاين',
  ]
    .filter(Boolean)
    .join(', ');

  const keywords = seo.keywords?.trim() || defaultKeywords;
  const canonicalUrl = `${origin}/`;
  const ogImage = resolveOgImage(tenant, origin);
  const sameAs = [hero.facebook_url, hero.youtube_url].filter(isAbsoluteHttpUrl);
  const whatsappUrl = formatWhatsAppLink(hero.whatsapp_number);
  const activeTracks = (tenant.settings?.academic_tracks || []).filter((t) => t.active);

  const areaServedNodes: Record<string, unknown>[] = [
    { '@type': 'Country', name: 'Egypt' },
    ...(seo.city?.trim() ? [{ '@type': 'City', name: seo.city.trim() }] : []),
    ...areasList.map((area) => ({ '@type': 'Place', name: area })),
  ];

  const orgLogoUrl = isAbsoluteHttpUrl(tenant.logo_url)
    ? tenant.logo_url
    : tenant.theme_key === 'shazly'
    ? `${origin}/favicon-compass-192.png`
    : `${origin}/favicon-default-192.png`;

  const orgNode: Record<string, unknown> = {
    '@type': 'EducationalOrganization',
    '@id': `${origin}/#organization`,
    name: tenant.brand_name,
    ...(alternateNames.length > 0 ? { alternateName: alternateNames } : {}),
    url: canonicalUrl,
    description,
    logo: orgLogoUrl,
    areaServed: areaServedNodes,
    ...(seo.city?.trim()
      ? {
          address: {
            '@type': 'PostalAddress',
            addressLocality: seo.city.trim(),
            addressCountry: 'EG',
          },
        }
      : {}),
    ...(centersList.length > 0
      ? {
          location: centersList.map((centerName) => ({
            '@type': 'Place',
            name: centerName,
            ...(seo.city?.trim()
              ? {
                  address: {
                    '@type': 'PostalAddress',
                    addressLocality: seo.city.trim(),
                    addressCountry: 'EG',
                  },
                }
              : {}),
          })),
        }
      : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(whatsappUrl
      ? {
          contactPoint: {
            '@type': 'ContactPoint',
            contactType: 'student support',
            url: whatsappUrl,
            availableLanguage: ['ar', 'en'],
          },
        }
      : {}),
  };

  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      name: preferredSiteName,
      ...(websiteAlternateNames.length > 0 ? { alternateName: websiteAlternateNames } : {}),
      url: canonicalUrl,
      inLanguage: 'ar-EG',
      publisher: { '@id': `${origin}/#organization` },
    },
    orgNode,
  ];

  if (hero.teacher_name) {
    graph.push({
      '@type': 'Person',
      '@id': `${origin}/#teacher`,
      name: hero.teacher_name,
      ...(alternateNames.length > 0 ? { alternateName: alternateNames } : {}),
      jobTitle: hero.teacher_title || seo.subject_name || 'معلم ثانوي عام',
      worksFor: { '@id': `${origin}/#organization` },
      ...(seo.city?.trim()
        ? {
            homeLocation: {
              '@type': 'Place',
              name: seo.city.trim(),
              address: {
                '@type': 'PostalAddress',
                addressLocality: seo.city.trim(),
                addressCountry: 'EG',
              },
            },
          }
        : {}),
      ...(topicsList.length > 0 || seo.subject_name
        ? {
            knowsAbout: [
              ...(seo.subject_name ? [seo.subject_name] : []),
              'الثانوية العامة المصرية',
              'البكالوريا المصرية',
              ...topicsList,
            ],
          }
        : {}),
      ...(isAbsoluteHttpUrl(hero.teacher_photo_url) ? { image: hero.teacher_photo_url } : {}),
      ...(sameAs.length > 0 ? { sameAs } : {}),
    });
  }

  if (courses.length > 0) {
    graph.push({
      '@type': 'ItemList',
      name: `كورسات ${tenant.brand_name}`,
      numberOfItems: courses.length,
      itemListElement: courses.slice(0, 30).map((course, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${origin}/course/${course.id}`,
        item: {
          '@type': 'Course',
          name: course.title,
          description:
            course.description ||
            `${course.title} — ${getGradeLabelAr(course.grade_level)} (${getEduLabelAr(course.education_type)})`,
          url: `${origin}/course/${course.id}`,
          inLanguage: 'ar',
          educationalLevel: getGradeLabelAr(course.grade_level),
          provider: { '@id': `${origin}/#organization` },
          ...(seo.subject_name ? { about: seo.subject_name } : {}),
          ...(isAbsoluteHttpUrl(course.thumbnail_url) ? { image: course.thumbnail_url } : {}),
          offers: {
            '@type': 'Offer',
            price: Number(course.price || 0),
            priceCurrency: 'EGP',
            availability: 'https://schema.org/InStock',
            url: `${origin}/course/${course.id}`,
          },
        },
      })),
    });
  }

  const faqEntries: Record<string, unknown>[] = [
    {
      '@type': 'Question',
      name: `كيف يمكنني الاشتراك في ${tenant.brand_name}؟`,
      acceptedAnswer: {
        '@type': 'Answer',
        text: `قم بإنشاء حساب طالب برقم هاتفك المصري من صفحة التسجيل على ${tenant.brand_name}، ثم فعّل الكورس المطلوب باستخدام كود التفعيل من السنتر أو الدعم الفني.`,
      },
    },
    {
      '@type': 'Question',
      name: `ما هي الصفوف الدراسية المتاحة في ${tenant.brand_name}؟`,
      acceptedAnswer: {
        '@type': 'Answer',
        text: `تغطي المنصة طلاب الصف الأول الثانوي والثاني الثانوي والثالث الثانوي بنظامي الثانوية العامة والبكالوريا المصرية (عربي ولغات، أونلاين وسنتر).`,
      },
    },
    {
      '@type': 'Question',
      name: 'هل تشمل الكورسات امتحانات ومذكرات؟',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'نعم، تضم المنصة محاضرات فيديو عالية الجودة، مذكرات PDF منظمة، وواجبات وامتحانات إلكترونية بتصحيح فوري وتصحيح للأسئلة المقالية ومتابعة مستمرة لمستوى الطالب.',
      },
    },
  ];

  if (seo.city?.trim() || centersList.length > 0 || areasList.length > 0) {
    faqEntries.push({
      '@type': 'Question',
      name: `ما هي أماكن وسناتر ${hero.teacher_name || tenant.brand_name} وهل يوجد نظام أونلاين؟`,
      acceptedAnswer: {
        '@type': 'Answer',
        text: `يتواجد ${hero.teacher_name || tenant.brand_name}${
          seo.city?.trim() ? ` في محافظة ${seo.city.trim()}` : ''
        }${areasList.length > 0 ? ` (${areasList.join('، ')})` : ''}${
          centersList.length > 0 ? ` عبر: ${centersList.join('، ')}` : ''
        }، بالإضافة إلى إتاحة جميع الكورسات والمراجعات أونلاين لطلاب الثانوية العامة في جميع محافظات مصر عبر المنصة الرسمية.`,
      },
    });
  }

  graph.push({
    '@type': 'FAQPage',
    mainEntity: faqEntries,
  });

  // Truthful, accessible sr-only semantic HTML for non-JS crawlers (ChatGPT, Perplexity, WhatsApp, Googlebot wave 1)
  const coursesHtml =
    courses.length > 0
      ? `<section aria-label="الكورسات المتاحة"><h2>الكورسات والمحاضرات المتاحة</h2><ul>${courses
          .map((c) => {
            const grade = getGradeLabelAr(c.grade_level);
            const edu = getEduLabelAr(c.education_type);
            const track = getTrackLabelAr(c.academic_track, tenant);
            const priceLabel = Number(c.price) > 0 ? `${c.price} جنيه مصري` : 'مجاني';
            return `<li><article><h3><a href="${escapeHtml(`${origin}/course/${c.id}`)}">${escapeHtml(
              c.title
            )}</a></h3>${
              c.description ? `<p>${escapeHtml(c.description)}</p>` : ''
            }<p>${escapeHtml(grade)} — ${escapeHtml(edu)}${
              track ? ` — ${escapeHtml(track)}` : ''
            } — ${c.lessons_count} محاضرة — ${c.assessments_count} اختبار — ${escapeHtml(
              priceLabel
            )}</p></article></li>`;
          })
          .join('')}</ul></section>`
      : '';

  const locationHtml =
    seo.city?.trim() || areasList.length > 0 || centersList.length > 0
      ? `<section aria-label="أماكن التدريس والسناتر"><h2>الأماكن والسناتر ونظام الأونلاين</h2><p>${
          seo.city?.trim() ? `المحافظة: ${escapeHtml(seo.city.trim())}. ` : ''
        }${areasList.length > 0 ? `المناطق: ${escapeHtml(areasList.join('، '))}. ` : ''}${
          centersList.length > 0 ? `السناتر: ${escapeHtml(centersList.join('، '))}. ` : ''
        }كما تتوفر جميع المحاضرات أونلاين لطلاب مصر بالكامل.</p></section>`
      : '';

  const topicsHtml =
    topicsList.length > 0
      ? `<section aria-label="موضوعات ومهارات المنهج"><h2>محتوى ومهارات ${escapeHtml(
          seo.subject_name || 'المنهج الدراسي'
        )}</h2><p>${escapeHtml(topicsList.join(' — '))}</p></section>`
      : '';

  const tracksHtml =
    activeTracks.length > 0
      ? `<section aria-label="الشعب والمسارات"><h2>الصفوف والشُعب المدعومة</h2><p>الصف الأول الثانوي، الصف الثاني الثانوي، الصف الثالث الثانوي — ${escapeHtml(
          activeTracks.map((t) => t.label).join('، ')
        )}</p></section>`
      : '';

  const highlightsHtml =
    hero.highlights && hero.highlights.length > 0
      ? `<section aria-label="مميزات المنصة"><h2>مميزات المنصة</h2><ul>${hero.highlights
          .map((h) => `<li>${escapeHtml(h)}</li>`)
          .join('')}</ul></section>`
      : '';

  const socialLinksHtml = [
    whatsappUrl ? `<a href="${escapeHtml(whatsappUrl)}">تواصل عبر واتساب</a>` : '',
    isAbsoluteHttpUrl(hero.youtube_url)
      ? `<a href="${escapeHtml(hero.youtube_url)}">قناة يوتيوب الرسمية</a>`
      : '',
    isAbsoluteHttpUrl(hero.facebook_url)
      ? `<a href="${escapeHtml(hero.facebook_url)}">صفحة فيسبوك الرسمية</a>`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const srOnlyFallbackHtml = `<div class="edge-seo-shell" lang="ar" dir="rtl"><header><p><strong>${escapeHtml(
    preferredSiteName
  )}</strong></p><h1>${escapeHtml(
    hero.headline?.trim() || preferredSiteName
  )}</h1>${
    hero.teacher_name
      ? `<p>${escapeHtml(hero.teacher_name)}${
          hero.teacher_title ? ` — ${escapeHtml(hero.teacher_title)}` : ''
        }${alternateNames.length > 0 ? ` (${escapeHtml(alternateNames.slice(0, 5).join(' / '))})` : ''}</p>`
      : ''
  }<p>${escapeHtml(description)}</p><nav><a href="${escapeHtml(
    `${origin}/register`
  )}">إنشاء حساب طالب جديد</a> <a href="${escapeHtml(
    `${origin}/login`
  )}">تسجيل الدخول</a> ${socialLinksHtml}</nav></header><main>${coursesHtml}${locationHtml}${topicsHtml}${tracksHtml}${highlightsHtml}</main></div>`;

  const ogTitle = seo.og_title?.trim() || clampSocialText(title, 52);
  const ogDescription = seo.og_description?.trim() || clampSocialText(description, 95);

  return {
    title,
    description,
    ogTitle,
    ogDescription,
    canonicalUrl,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1',
    keywords,
    ogType: 'website',
    ogImage,
    siteName: preferredSiteName,
    googleSiteVerification: sanitizeVerificationToken(seo.google_site_verification),
    clarityProjectId: sanitizeClarityId(seo.clarity_project_id),
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': graph,
    },
    srOnlyFallbackHtml,
    themeKey: tenant.theme_key || 'default',
  };
}

export function buildCourseSeoPayload(
  tenant: EdgeTenant,
  preview: EdgePublicCoursePreview,
  origin: string
): PageSeoPayload {
  const { course, lessons, assessments } = preview;
  const seo = tenant.settings?.seo || {};
  const hero = tenant.hero_config || {};
  const gradeLabel = getGradeLabelAr(course.grade_level);
  const eduLabel = getEduLabelAr(course.education_type);
  const trackLabel = getTrackLabelAr(course.academic_track, tenant);

  const title = `${course.title} — ${gradeLabel} | ${tenant.brand_name}`;
  const description =
    course.description?.trim() ||
    `اشترك في كورس ${course.title} لطلاب ${gradeLabel} (${eduLabel}${
      trackLabel ? ` - ${trackLabel}` : ''
    }) على ${tenant.brand_name}. يضم ${lessons.length} محاضرة و${assessments.length} اختبار وواجب.`;

  const keywords = [
    course.title,
    gradeLabel,
    eduLabel,
    trackLabel,
    seo.subject_name,
    hero.teacher_name,
    tenant.brand_name,
    'الثانوية العامة',
    'البكالوريا المصرية',
  ]
    .filter(Boolean)
    .join(', ');

  const canonicalUrl = `${origin}/course/${course.id}`;
  const ogImage = resolveOgImage(tenant, origin, course.thumbnail_url);
  const priceLabel = Number(course.price) > 0 ? `${course.price} جنيه مصري` : 'مجاني';

  const courseNode: Record<string, unknown> = {
    '@type': 'Course',
    '@id': `${canonicalUrl}#course`,
    name: course.title,
    description,
    url: canonicalUrl,
    inLanguage: 'ar',
    educationalLevel: gradeLabel,
    image: ogImage,
    provider: {
      '@type': 'EducationalOrganization',
      name: tenant.brand_name,
      url: `${origin}/`,
    },
    ...(hero.teacher_name
      ? {
          instructor: {
            '@type': 'Person',
            name: hero.teacher_name,
            ...(hero.teacher_title ? { jobTitle: hero.teacher_title } : {}),
          },
        }
      : {}),
    ...(seo.subject_name ? { about: seo.subject_name } : {}),
    offers: {
      '@type': 'Offer',
      price: Number(course.price || 0),
      priceCurrency: 'EGP',
      availability: 'https://schema.org/InStock',
      url: canonicalUrl,
    },
    hasCourseInstance: {
      '@type': 'CourseInstance',
      courseMode: 'online',
      inLanguage: 'ar',
    },
    ...(lessons.length > 0
      ? {
          syllabusSections: lessons.slice(0, 60).map((l) => ({
            '@type': 'Syllabus',
            name: l.section_title ? `${l.section_title}: ${l.title}` : l.title,
            ...(l.description ? { description: l.description } : {}),
          })),
        }
      : {}),
  };

  const breadcrumbNode: Record<string, unknown> = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: tenant.brand_name,
        item: `${origin}/`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: course.title,
        item: canonicalUrl,
      },
    ],
  };

  const lessonsHtml =
    lessons.length > 0
      ? `<section aria-label="محتوى الكورس"><h2>محاضرات الكورس (${lessons.length})</h2><ol>${lessons
          .map(
            (l) =>
              `<li>${l.section_title ? `<strong>${escapeHtml(l.section_title)}:</strong> ` : ''}${escapeHtml(
                l.title
              )}${l.is_free_preview ? ' (حصة مجانية)' : ''}${
                l.description ? `<p>${escapeHtml(l.description)}</p>` : ''
              }</li>`
          )
          .join('')}</ol></section>`
      : '';

  const assessmentsHtml =
    assessments.length > 0
      ? `<section aria-label="الاختبارات والواجبات"><h2>الامتحانات والواجبات (${assessments.length})</h2><ul>${assessments
          .map(
            (a) =>
              `<li>${escapeHtml(a.title)} (${a.type === 'homework' ? 'واجب' : 'امتحان'}${
                a.duration_minutes ? ` — ${a.duration_minutes} دقيقة` : ''
              })</li>`
          )
          .join('')}</ul></section>`
      : '';

  const srOnlyFallbackHtml = `<div class="edge-seo-shell" lang="ar" dir="rtl"><nav><a href="${escapeHtml(
    `${origin}/`
  )}">${escapeHtml(tenant.brand_name)}</a></nav><main><article><h1>${escapeHtml(
    course.title
  )}</h1><p>${escapeHtml(description)}</p><p>${escapeHtml(gradeLabel)} — ${escapeHtml(eduLabel)}${
    trackLabel ? ` — ${escapeHtml(trackLabel)}` : ''
  } — السعر: ${escapeHtml(priceLabel)}</p>${lessonsHtml}${assessmentsHtml}<p><a href="${escapeHtml(
    `${origin}/register`
  )}">إنشاء حساب للاشتراك في الكورس</a> | <a href="${escapeHtml(
    `${origin}/login`
  )}">تسجيل الدخول</a></p></article></main></div>`;

  const ogTitle = clampSocialText(`${course.title} — ${gradeLabel}`, 58);
  const ogDescription = clampSocialText(
    course.description?.trim() ||
      `${gradeLabel} • ${lessons.length} محاضرة • ${assessments.length} اختبار على ${tenant.brand_name}`,
    95
  );

  return {
    title,
    description,
    ogTitle,
    ogDescription,
    canonicalUrl,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1',
    keywords,
    ogType: 'article',
    ogImage,
    siteName: resolvePreferredSiteName(tenant),
    googleSiteVerification: sanitizeVerificationToken(seo.google_site_verification),
    clarityProjectId: sanitizeClarityId(seo.clarity_project_id),
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [breadcrumbNode, courseNode],
    },
    srOnlyFallbackHtml,
    themeKey: tenant.theme_key || 'default',
  };
}

export function renderHeadInjectionHtml(payload: PageSeoPayload, origin?: string): string {
  const effectiveOrigin = origin || new URL(payload.canonicalUrl).origin;
  const parts: string[] = [
    `<meta name="description" content="${escapeHtml(payload.description)}" />`,
    `<meta name="robots" content="${escapeHtml(payload.robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(payload.canonicalUrl)}" />`,
    `<link rel="ard" href="${escapeHtml(`${effectiveOrigin}/.well-known/ard.json`)}" type="application/json" />`,
  ];

  if (payload.themeKey === 'shazly') {
    parts.push(
      `<link rel="icon" type="image/png" sizes="192x192" href="${escapeHtml(`${effectiveOrigin}/favicon-compass-192.png`)}" />`,
      `<link rel="icon" type="image/png" sizes="48x48" href="${escapeHtml(`${effectiveOrigin}/favicon-compass-48.png`)}" />`,
      `<link rel="shortcut icon" href="${escapeHtml(`${effectiveOrigin}/favicon-compass.ico`)}" />`,
      `<link rel="apple-touch-icon" sizes="180x180" href="${escapeHtml(`${effectiveOrigin}/apple-touch-icon-shazly.png`)}" />`
    );
  } else if (payload.themeKey === 'elmourakh') {
    parts.push(
      `<link rel="icon" type="image/svg+xml" href="${escapeHtml(`${effectiveOrigin}/favicon-elmourakh.svg?v=1`)}" />`
    );
  } else {
    parts.push(
      `<link rel="icon" type="image/png" sizes="192x192" href="${escapeHtml(`${effectiveOrigin}/favicon-default-192.png`)}" />`,
      `<link rel="shortcut icon" href="${escapeHtml(`${effectiveOrigin}/favicon.ico`)}" />`
    );
  }

  if (payload.keywords) {
    parts.push(`<meta name="keywords" content="${escapeHtml(payload.keywords)}" />`);
  }

  if (payload.googleSiteVerification) {
    parts.push(
      `<meta name="google-site-verification" content="${escapeHtml(
        payload.googleSiteVerification
      )}" />`
    );
  }

  const socialTitle = payload.ogTitle || payload.title;
  const socialDescription = payload.ogDescription || payload.description;

  // Open Graph & Twitter Cards (WhatsApp, Facebook, X, Telegram rich previews)
  parts.push(
    `<meta name="application-name" content="${escapeHtml(payload.siteName)}" />`,
    `<meta property="og:type" content="${escapeHtml(payload.ogType)}" />`,
    `<meta property="og:locale" content="ar_EG" />`,
    `<meta property="og:site_name" content="${escapeHtml(payload.siteName)}" />`,
    `<meta property="og:title" content="${escapeHtml(socialTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(socialDescription)}" />`,
    `<meta property="og:url" content="${escapeHtml(payload.canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(payload.ogImage)}" />`,
    ...(payload.ogImage.endsWith('/og-shazly.png')
      ? [
          `<meta property="og:image:type" content="image/png" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta property="og:image:alt" content="${escapeHtml(socialTitle)}" />`,
        ]
      : payload.ogImage.endsWith('/og-elmourakh.jpg')
      ? [
          `<meta property="og:image:type" content="image/jpeg" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta property="og:image:alt" content="${escapeHtml(socialTitle)}" />`,
        ]
      : []),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(socialTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(socialDescription)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(payload.ogImage)}" />`
  );

  // Zero-FOUC accessible sr-only CSS for the initial semantic fallback shell
  if (payload.srOnlyFallbackHtml) {
    parts.push(
      `<style>.edge-seo-shell{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}</style>`
    );
  }

  if (payload.jsonLd) {
    parts.push(safeJsonLdScript(payload.jsonLd));
  }

  if (payload.clarityProjectId) {
    const cid = payload.clarityProjectId;
    parts.push(
      `<script data-clarity-id="${cid}">(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i+"?ref=bwt";y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${cid}");</script>`
    );
  }

  return parts.join('\n    ');
}

