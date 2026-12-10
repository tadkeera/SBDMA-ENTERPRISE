# حزمة تنفيذ Backend لمنظومة SBDMA — v1.0

## القرار التقني المقترح
- Backend: NestJS + TypeScript (Modular Monolith).
- قاعدة البيانات: PostgreSQL على خادم الهيئة.
- الوصول إلى البيانات: SQL-first عبر `pg` للحفاظ على أسماء schemas والدوال الحالية وعدم إدخال ORM migrations تتعارض مع SQL المعتمد.
- الواجهة: PWA تستهلك REST API فقط.
- الهوية: مزود OIDC/OAuth2 معتمد من الهيئة؛ لا نخزن كلمات المرور في جداول المنظومة.
- SIAMED: تكامل وارد للقراءة فقط، بعد فحص واجهة/ملفات المصدر الحقيقية.

هذا اختيار افتراضي قابل للتغيير قبل التنفيذ، وليس قرار شراء أو اعتماد تقني نهائي.

## بنية الوحدات
`identity`, `workflow`, `inventory`, `holds`, `transport`, `laboratory`,
`inspection`, `complaints`, `recall`, `reporting`, `integration`.

كل وحدة تملك Controllers/DTOs/Application Services/Repositories خاصة بها.
أما العمليات ذات الأثر المالي/المخزني/الرقابي فتُنفذ عبر Core Transaction Engine،
ولا يجوز أن تنفذها الشاشة أو repository بتحديث مباشر للأرصدة أو الحالات المحمية.

## قواعد أمنية غير قابلة للتجاوز
1. لا تثق بأي `userId`, `role`, `permission`, `facilityId` يأتي من جسم الطلب.
2. هوية المستخدم تؤخذ من رمز موثّق، ثم تربط بـ `core.app_users`.
3. الصلاحيات تُحمّل من قاعدة البيانات/سياسة مركزية مع نطاق المنشأة.
4. الخادم وحده يضبط `app.user_id`, `app.request_id`, `app.facility_id` داخل المعاملة.
5. كل command يغير الحالة يتطلب `Idempotency-Key`.
6. القرارات المعتمدة والقيود والحركات append-only.
7. الفصل بين طالب الإجراء ومعتمده يطبق في الخادم وقاعدة البيانات.
8. لا تُفتح الشبكة إلى PostgreSQL للـPWA أو الإنترنت؛ الاتصال من Backend فقط.

## التشغيل المحلي الأولي
1. انسخ `.env.example` إلى `.env` وعدّل القيم محلياً.
2. عيّن `POSTGRES_PASSWORD` في بيئة shell.
3. شغّل `docker compose up -d postgres`.
4. طبّق Schema v2.1 ثم Transaction Engine v1.0 على قاعدة اختبار مستعادة.
5. شغّل `npm install` ثم `npm run start:dev`.

> لا تُطبّق ملفات SQL على الإنتاج مباشرة. هذه الحزمة هي scaffold أولي؛ وحدات الإدارات فارغة عمداً حتى تُنفذ بعد تثبيت العقود والسياسات واختبارات PostgreSQL.

## ترتيب التنفيذ
1. تثبيت الهيكل والتهيئة وقواعد logging/configuration.
2. OIDC authentication وربط الهوية بمستخدم الهيئة.
3. Authorization: permission catalog + role grants + facility scope + separation of duties.
4. Workflow service: submit/review/return/approve/reject/execute/close.
5. Inventory/Hold/Transport/Laboratory عبر معاملات DB موحدة.
6. Inspection/Complaints/Recall/Reporting.
7. توليد عميل PWA من OpenAPI.
8. اختبارات التكامل والتزامن والصلاحيات والنسخ الاحتياطي والاستعادة.

## حالة هذا التسليم
- هيكل NestJS والوحدات المركزية: موجودة كقالب أولي.
- PostgreSQL transaction wrapper: موجود.
- permission guard: قالب fail-closed، لكنه لا يكتمل قبل ربطه بمزود الهوية ومصدر الصلاحيات.
- Controllers وخدمات الأعمال الفعلية: لم تُنفذ بعد.
- OIDC/JWKS verification: نقطة تكامل مطلوبة وليست مفعلة في هذا القالب.
- SQL engine: مرفق كمرجع ويحتاج استكمال فجواته المعروفة قبل الإنتاج.
- لم يتم تشغيل الحزمة أو اختبارها ضد PostgreSQL في بيئة الهيئة.

## متطلبات القبول قبل ربط PWA
- نجاح اختبارات migration على PostgreSQL 15+.
- اختبار actor context مع منع تزوير الهوية.
- اختبار facility scoping لكل endpoint.
- اختبار idempotency بإعادة إرسال الطلب نفسه والمتعارض.
- اختبار التزامن على نفس lot/location وإثبات عدم سلبية الرصيد.
- اختبار الفصل بين الواجبات ومسارات الاعتماد.
- اختبار انتقالات Workflow غير المسموحة.
- اختبار عدم تحرير أي hold أو إصدار أي شحنة دون قرار مخول.
- مراجعة أمنية، سجلات تدقيق، نسخ احتياطي، وPITR واستعادة مجربة.
