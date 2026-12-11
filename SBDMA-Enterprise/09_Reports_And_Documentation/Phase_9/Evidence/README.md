# أدلة المرحلة 9 — فهرس

**المرحلة:** 9 — الاختبارات والإصلاح
**التاريخ:** 2026-12-12
**وثيقة الفتح:** `../PHASE_9_OPENING.md`
**نطاق التنفيذ:** وضع `demo` الاصطناعي للواجهة وقاعدة الاختبار المعزولة `sbdma_test` فقط — لا إنتاج ولا بيانات حقيقية.

---

## الملفات

| الملف | المحتوى |
|---|---|
| `raw/playwright_demo.log` | تشغيل Playwright E2E ‏(وضع `demo`): ‏7/7 نجحت (دخول/خطأ/لوحة/تنقل/خروج/RTL + كل الأقسام الاثني عشر) على Chromium ‏160.0.8195.19 |
| `raw/playwright_real.log` | تشغيل Playwright E2E ‏(وضع `dev:real`): ‏1/1 نجح مقابل الخلفية الحقيقية وقاعدة `sbdma_test` |
| `raw/gates_rerun.log` | إعادة تشغيل بوابات القاعدة: أعداد الكائنات (93 جدولًا/174 FK)، ‏SoD PASS، رفض تعديل التدقيق، استعادة أسبوعية OK ‏7.84s |
| `raw/g17_load_summary.json` | إعادة قياس حمل G-17: ‏2,359 طلبًا/20s، ‏0 أخطاء، 117.3 RPS، ‏p50 ‏37.1ms‏/p95 ‏77.4ms‏/p99 ‏374.3ms |
| `raw/g17_load_requests.csv` | تفاصيل كل طلب في إعادة قياس الحمل |

## أدوات إعادة التنفيذ

| الملف | الاستخدام |
|---|---|
| `../../../04_Backend_API/sbdma-pwa/playwright.config.ts` | إعداد Playwright بوضعين `demo`/`dev:real` (خادم تلقائي على 5173) |
| `../../../04_Backend_API/sbdma-pwa/e2e/smoke.spec.ts` | سيناريوهات E2E الأساسية الستة |
| `../../../04_Backend_API/sbdma-pwa/e2e/navigation.spec.ts` | تنقل شامل لكل أقسام الواجهة |
| `../../../04_Backend_API/sbdma-pwa/e2e/real.spec.ts` | دخول وتنقل حقيقي عبر الخلفية والقاعدة المعزولة |
| `../Tools/e2e_setup_user.cjs` | إعادة تعيين كلمة مرور مستخدم الاختبار الاصطناعي من متغير بيئة فقط |
| `../../../04_Backend_API/sbdma-pwa/package.json` | سكربتات `test:e2e` و`test:e2e:install` و`test:coverage` |

التشغيل المحلي:

```powershell
cd SBDMA-Enterprise\04_Backend_API\sbdma-pwa
npm ci
npx playwright install chromium
npm run test:e2e
# dev:real: شغّل الخلفية على 3000 مقابل sbdma_test ثم:
# $env:E2E_REAL='1'; $env:E2E_USERNAME='...'; $env:E2E_PASSWORD='...'; npm run test:e2e
```

## حدود الأدلة

- وضع `demo` بيانات اصطناعية بالكامل ولا يتصل بخلفية حقيقية؛ وضع `dev:real` موثق محليًا ويشغّل في CI بوضع `demo` فقط حاليًا.
- لا أسرار ولا بيانات اعتماد حقيقية في الأدلة؛ بيانات `demo/demo` موثقة وعلنية بتصميمها، وكلمة مرور `dev:real` مؤقتة لم تُسجَّل.
- أرقام التغطية مسجلة في `PHASE_9_PROGRESS_REPORT.md` §5؛ ملفات التغطية التفصيلية (`coverage/`) محلية غير ملتزمة بالمستودع.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
