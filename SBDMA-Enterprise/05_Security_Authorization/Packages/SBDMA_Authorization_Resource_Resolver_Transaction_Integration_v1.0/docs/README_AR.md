# SBDMA Authorization Resource Resolver & Transaction Integration v1.0

## الغرض
ربط التفويض بالسجل الفعلي في PostgreSQL. لا تقبل دوال المحرك نطاقًا إداريًا يرسله العميل؛ بل تستخرج المنشأة من السجل المرتبط بالعملية.

## ترتيب الترحيلات
1. `SBDMA_Database_Schema_v2.1.sql`
2. `SBDMA_Core_Transaction_Engine_v1.0.sql`
3. `SBDMA_Security_Database_Extension_v1.0.sql`
4. `SBDMA_Authorization_Engine_v1.0.sql`
5. `SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql`

يجب مراجعة نسخ الملفات السابقة المطبقة فعليًا ومطابقة checksums قبل الترحيل. لا تشغل هذه الحزمة فوق مخطط غير معروف.

## كيف يتم حل النطاق؟
- Inventory/Holds: `logistics.locations.facility_id` ثم `core.facilities.organization_id` و`organizational_unit_id`.
- Transport reserve/unreserve/dispatch: `transport.permits.source_location_id`.
- Transport receive: `transport.permits.destination_location_id`، مع التحقق من مطابقته لموقع الاستلام المطلوب.
- Laboratory: `laboratory.test_orders.laboratory_facility_id` عبر نتيجة الاختبار.
- Inspection: `inspection.inspections.facility_id`.

## قواعد مهمة
- لا تمرر `organization_id` أو `organizational_unit_id` أو `facility_id` من DTO إلى قرار التفويض.
- لا تنفذ قراءة السجل في معاملة ثم التعديل في معاملة ثانية. يجب أن يكون resolver والتحقق والتعديل وتسجيل الإجراء ضمن معاملة واحدة.
- دوال الأوامر المنشورة تستخدم `SECURITY DEFINER` مع `search_path = pg_catalog` ثابت؛ يجب نقل ملكيتها إلى دور مالك مخصص `NOLOGIN` غير superuser، والتأكد من عدم قدرة أدوار غير موثوقة على CREATE في أي schema ضمن المسار.
- لا تمنح التطبيق `EXECUTE` على `engine.post_inventory`، ولا صلاحيات تعديل جداول الأرصدة أو دفتر المخزون مباشرة.
- يسجل NestJS رفض التفويض في `audit.security_events` بعد rollback، بمعاملة مستقلة؛ يجب مراقبة فشل كتابة سجل الرفض. يتطلب ذلك منح INSERT/sequence لدور الكتابة وفق سياسة الهيئة، مع منع UPDATE/DELETE/TRUNCATE.
- راجع منح `EXECUTE` للدوال الجديدة؛ PostgreSQL يمنح PUBLIC صلاحية EXECUTE افتراضيًا، ولذلك تلغيها الهجرة. أضف منحًا صريحة للدوال المعتمدة فقط بعد تحديد اسم دور التشغيل.
- `app.user_id` و`app.request_id` يضبطهما الخادم من سياق موثوق. لا تقبل actor id من جسم الطلب أو query string. يجب حصر بيانات اتصال قاعدة البيانات في Backend؛ متغيرات PostgreSQL المخصصة ليست بديلًا عن عزل حساب قاعدة البيانات ومنع SQL injection.
- لا تمنح دور التطبيق ملكية المخططات أو جداول السياسات الأمنية.

## Inspection: حد التنفيذ الحالي
مخطط v2.1 ومحرك Core Transaction Engine لا يحتويان دالة تغيير حالة تفتيش مخصصة. لذلك توفر الحزمة `engine.authorize_inspection_action` وخدمة NestJS تضمن أن فحص الصلاحية والتعديل المستقبلي يحدثان في معاملة واحدة. لا تدعي الحزمة أنها نفذت دورة حياة التفتيش أو قواعد اعتماد تقرير التفتيش؛ يلزم تصميمها واعتمادها كعملية أعمال مستقلة.

## SoD
- اعتماد نتيجة المختبر يمنع المحلل أو المراجع من اعتماد النتيجة نفسها.
- يسجل كل إجراء مكتمل في `security.authorization_action_history` داخل معاملة العملية. قواعد `security.sod_rules` الأخرى لا تعمل إلا بعد إدخال قواعدها المعتمدة من الهيئة.
- لا تضع قواعد قانونية أو صلاحيات استثنائية افتراضية في قاعدة البيانات دون اعتماد.

## API / NestJS
الخدمات الجديدة تنفذ استدعاءات SQL المعتمدة فقط عبر `DatabaseService.withActorTransaction`. لم تُضف Controllers عامة؛ لأن طبقة Identity/Middleware الحالية لا تزال غير مكتملة ولا يجوز نشر endpoint دون حارس مصادقة موثوق. أضف Controllers لاحقًا بعد اكتمال Identity Adapter وفرض Authentication Guard على مستوى التطبيق.

## اختبار القبول
راجع `tests/ACCEPTANCE_TEST_PLAN_AR.md` وملف `authorization_resource_resolver_acceptance.sql`. الاختبارات تعتمد على معرفات fixture من قاعدة اختبار معتمدة، ولا تنشئ موظفين أو صلاحيات إنتاجية تلقائيًا.

## الحالة
هذه حزمة تكامل معدة للمراجعة والاختبار. لم يتم تشغيلها على خادم PostgreSQL للهيئة، ولم يتم اختبارها ضد بيانات تشغيل فعلية. لا تعتمد للإنتاج قبل الترحيل على نسخة staging، مراجعة grants، وتشغيل اختبارات القبول.
