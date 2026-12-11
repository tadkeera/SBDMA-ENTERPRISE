# العيب AUTHZ-06 — نطاق الوحدة التنظيمية معكوس

**المرحلة:** 2 — تنفيذ قاعدة البيانات والتحقق منها
**التاريخ:** 2026-12-10
**الاختبار:** `AUTHZ-06` من حزمة قبول التفويض (14 اختباراً)
**الحالة:** **FAIL موثق ومقصود** — الاختبار يعكس الدلالة الموثقة، والفشل يكشف عيباً في التنفيذ لا في الاختبار.
**الملف المصدر:** `05_Security_Authorization/Database/SBDMA_Authorization_Engine_v1.0.sql` (الأسطر 98–108)

---

## 1. الدلالة الموثقة

وفق توثيق محرك التفويض:

> «تعيين الدور على وحدة تنظيمية يشمل تلك الوحدة و**جميع الوحدات التابعة لها** (descendant units).»

أي: إذا مُنح المستخدم دوراً على «وحدة أ»، فيجب أن يغطي الدور موارد «وحدة أ» وموارد «وحدة أ الفرعية» التابعة لها.

---

## 2. السلوك الفعلي

الاختبار `AUTHZ-06` يستخدم:

| العنصر | القيمة |
|---|---|
| المستخدم | `u_unit_a` |
| تعيين الدور | على الوحدة الأم «وحدة أ» (`626d5033-0293-43e0-88a5-45648c483fe3`) |
| المورد | فحص `INSP-TEST-A` |
| وحدة منشأة المورد | «وحدة أ الفرعية» (`477f2b11-537a-4083-87d1-0d8de48567cd`) |
| الوحدة الأم للفرع | «وحدة أ» نفسها |

**النتيجة الفعلية:**

```text
PERMISSION_OR_SCOPE_DENIED: inspection.close
```

بينما المتوقع وفق الدلالة الموثقة: **ALLOW**. لذلك سُجل الاختبار `FAIL` مع توضيح السبب، ولم يُخفَ العيب.

---

## 3. السبب الجذري

الشرط الحالي في `security.require_permission` يبحث عن الوحدة المعينة داخل **أبناء** وحدة المورد:

```sql
-- Unit assignment includes the unit and all descendant units.
(p_organizational_unit_id IS NOT NULL AND ur.organizational_unit_id IN (
  WITH RECURSIVE unit_tree(id) AS (
    SELECT p_organizational_unit_id
    UNION ALL
    SELECT child.id
    FROM core.organizational_units child
    JOIN unit_tree parent ON child.parent_unit_id = parent.id
    WHERE child.is_active
  ) SELECT id FROM unit_tree
))
```

هذا يتحقق من: «هل الوحدة المعينة هي وحدة المورد أو إحدى الوحدات التابعة لها؟»
المطلوب منطقياً: «هل الوحدة المعينة هي وحدة المورد أو إحدى **وحداتها الأم** (ancestors)؟»

لذلك تعيين على وحدة أب لا يغطي مورداً في وحدة فرعية، وهو عكس الدلالة الموثقة.

---

## 4. الإصلاح المقترح (لم يُطبق — يحتاج اعتماد المالك)

استبدال كتلة نطاق الوحدة في `security.require_permission` بالمنطق التالي:

```sql
-- Unit assignment includes the unit and all descendant units.
-- Corrected: the assigned unit must be the resource unit itself or an ancestor.
(p_organizational_unit_id IS NOT NULL AND ur.organizational_unit_id IN (
  WITH RECURSIVE unit_ancestors(id) AS (
    SELECT p_organizational_unit_id
    UNION ALL
    SELECT u.parent_unit_id
    FROM core.organizational_units u
    JOIN unit_ancestors a ON u.id = a.id
    WHERE u.parent_unit_id IS NOT NULL
  ) SELECT id FROM unit_ancestors WHERE id IS NOT NULL
))
```

### إثبات الإصلاح

طُبق الإصلاح داخل معاملة على `sbdma_test` ثم أُلغيت (`ROLLBACK`) دون أي تغيير دائم في الشجرة أو الدالة. النتائج:

| السيناريو | المتوقع | النتيجة الفعلية |
|---|---|---|
| مورد في وحدة فرعية، والدور على الوحدة الأم (`AUTHZ-06`) | ALLOW | **ALLOWED** ✅ |
| مورد في وحدة شقيقة («وحدة ب»)، والدور على «وحدة أ» (`AUTHZ-07`) | DENY | **DENIED** ✅ |
| حالة الدالة بعد `ROLLBACK` | أصلية | **ORIGINAL** ✅ (لا يوجد `unit_ancestors` في `prosrc`) |

السجل الكامل: `Evidence/raw/authz06_fix_probe.log` و`authz06_fix_probe.sql`.

---

## 5. الأثر ونطاق التصحيح

- **الأثر:** أي دور مسند إلى وحدة إدارية عليا لا يصل إلى موارد الوحدات الفرعية التابعة لها؛ ما يوسّع الاعتماد على الأدوار العامة أو تعيينات الوحدات الفرعية يدوياً، ويخالف نموذج النطاق الهرمي المعتمد.
- **النطاق:** تعديل دالة واحدة `security.require_permission`؛ لا يمس واجهات API ولا بيانات.
- **التوافق:** الإصلاح يسمح بحالات كانت مرفوضة (سلوك أكثر اتساعاً في الاتجاه الصحيح)، ويحافظ على رفض الوحدات الشقيقة.
- **السبب في عدم التطبيق الآن:** التصحيح خارج نطاق إصلاحي SoD وIdempotency المعتمدين للمحرك. التطبيق يحتاج اعتماد مالك المشروع ضمن ترحيل تصحيحي لمحرك التفويض.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
