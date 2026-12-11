# SBDMA PWA — واجهة المستخدم

واجهة عربية RTL (React + TypeScript + Vite) لمنظومة SBDMA، تعمل فوق واجهات
Phase 5/6 البرمجية أو في وضع عرض تجريبي ببيانات اصطناعية.

## التشغيل المحلي (يعمل مباشرة دون خادم)

```powershell
cd SBDMA-Enterprise/04_Backend_API/sbdma-pwa
npm ci
npm run dev
```

افتح `http://localhost:5173` — يعمل الأمر `dev` افتراضياً في **وضع العرض
التجريبي** ببيانات اصطناعية، وتظهر لافتة صريحة بذلك. بيانات الدخول:
`demo / demo`.

## التشغيل مع الخادم الحقيقي

1. شغّل حزمة التفويض على المنفذ 3000.
2. نفّذ:

```powershell
npm run dev:real
```

يمرر Vite طلبات `/api` إلى `http://127.0.0.1:3000` تلقائياً (لا حاجة لإعداد
CORS محلياً). ويمكن ضبط خادم آخر عبر `VITE_API_BASE_URL`.

## البناء والنشر

```powershell
npm run build          # بناء إنتاجي (يتصل بخادم حقيقي)
npm run build:pages    # بناء GitHub Pages بمسار /SBDMA-ENTERPRISE/ ووضع تجريبي
npm run preview:pages  # معاينة بناء Pages محلياً
```

نشر GitHub Pages يتم آلياً عبر `.github/workflows/deploy-pages.yml` عند الدفع
إلى `main`. الرابط: <https://tadkeera.github.io/SBDMA-ENTERPRISE/>

## ملاحظات

- وضع العرض التجريبي لا يتصل بأي خادم ولا يدّعي بيانات حقيقية؛ كل السجلات
  المعروضة اصطناعية وموسومة بذلك.
- إخفاء عناصر التنقل حسب الصلاحيات للعرض فقط؛ الإنفاذ الفعلي على الخادم.
- توليد عميل OpenAPI آلياً يحتاج Java (غير مثبت على جهاز التطوير)؛ العميل
  المكتوب في `src/api/client.ts` يطابق العقد المستخدم.
