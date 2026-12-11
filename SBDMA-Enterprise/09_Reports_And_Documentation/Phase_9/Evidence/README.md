# أدلة المرحلة 9 — فهرس

**المرحلة:** 9 — الاختبارات والإصلاح
**التاريخ:** 2026-12-12
**وثيقة الفتح:** `../PHASE_9_OPENING.md`
**نطاق التنفيذ:** وضع `demo` الاصطناعي للواجهة وقاعدة الاختبار المعزولة `sbdma_test` فقط — لا إنتاج ولا بيانات حقيقية.

---

## الملفات

| الملف | المحتوى |
|---|---|
| `raw/playwright_demo.log` | تشغيل Playwright E2E ‏(وضع `demo`): 6/6 نجحت في 24.9 ثانية على Chromium ‏160.0.8195.19 |

## أدوات إعادة التنفيذ

| الملف | الاستخدام |
|---|---|
| `../../../04_Backend_API/sbdma-pwa/playwright.config.ts` | إعداد Playwright (خادم `demo` تلقائي على 5173) |
| `../../../04_Backend_API/sbdma-pwa/e2e/smoke.spec.ts` | سيناريوهات E2E الستة |
| `../../../04_Backend_API/sbdma-pwa/package.json` | سكربتات `test:e2e` و`test:e2e:install` |

التشغيل المحلي:

```powershell
cd SBDMA-Enterprise\04_Backend_API\sbdma-pwa
npm ci
npx playwright install chromium
npm run test:e2e
```

## حدود الأدلة

- وضع `demo` بيانات اصطناعية بالكامل ولا يتصل بخلفية حقيقية؛ وضع `dev:real` لم يُفعّل في CI بعد.
- لا أسرار ولا بيانات اعتماد حقيقية في الأدلة؛ بيانات `demo/demo` موثقة وعلنية بتصميمها.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
