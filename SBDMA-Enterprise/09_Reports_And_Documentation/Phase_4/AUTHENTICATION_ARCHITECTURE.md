# معمارية المصادقة المحلية والتفويض — SBDMA

**المرحلة:** 4 — الهوية والأدوار والصلاحيات
**التاريخ:** 2026-12-11
**القرار الحاكم:** قرار مالك المشروع المرفق (وثيقتا «Authentication Architecture Change & Authorization Matrix») — **إلغاء الاعتماد على مزود الهوية الخارجي نهائياً**، واستبداله بمصادقة محلية مستقلة بقاعدة البيانات، مع مصفوفة أدوار وصلاحيات v1.0 بصفتها **DRAFT — PENDING INSTITUTIONAL APPROVAL** حتى اعتمادها مؤسسياً.

> تحل هذه الوثيقة محل نموذج Stub/OIDC في تقرير التقدم الأولي للمرحلة 4؛ أُزيلت ملفاته (adapters/factory) ولا توجد أي اعتماديات خارجية: لا OIDC، لا OAuth2، لا JWKS، لا LDAP، لا SAML، لا Client ID/Secret.

---

## 1. مبادئ ملزمة

- لا تُخزّن كلمات المرور نصاً صريحاً أبداً؛ التجزئة scrypt بمعلمات مضمّنة في سلسلة التجزئة (`scrypt$N$r$p$salt$hash`)، ومسار ترقية لاحق إلى Argon2id ممكن بتوجيه البادئة.
- لا يقبل الخادم أي هوية أو دور أو صلاحية أو نطاق تنظيمي من العميل؛ الفاعل يُبنى من الجلسة والربط المحلي بالموظف فقط.
- إنشاء الحساب لا يمنح صلاحيات تلقائياً: الحساب يرتبط بـ`core.staff` ثم تُسند الأدوار ضمن نطاق محدد وتواريخeffective.
- التفويض على الخادم وفي قاعدة البيانات حصراً؛ إخفاء الشاشات ليس ضابطاً.

## 2. تدفقات الدخول والجلسات

| التدفق | السلوك |
|---|---|
| الدخول | `POST /auth/login` — تحقق التجزئة، قفل بعد تكرار الفشل، تسجيل كل محاولة |
| MFA | إن فُعّلت: جلسة `MFA_PENDING` قصيرة ← `POST /auth/login/mfa` ‏(TOTP RFC 6238، سرّ مشفر AES-256-GCM ببيئة) |
| الجلسة | توكن شفاف عشوائي، يُخزّن SHA-256 فقط في `security.sessions`، قابل للإبطال فورياً |
| الخروج | `POST /auth/logout` يبطل الجلسة الحالية؛ تغيير الحالة/كلمة المرور يبطل جلسات المستخدم |
| تغيير كلمة المرور | تحقق الحالية + سياسة قوة (12+ بحروف وأرقام ورمز) + إبطال الجلسات الأخرى |
| الاستعادة | مسؤول مخوّل يصدر توكناً أحادي الاستخدام (60 دقيقة افتراضياً) يُسلّم خارج النطاق ثم `redeem` |
| القفل | بعد المحاولات الفاشلة المتتالية (افتراضي 5) يُقفل الحساب مؤقتاً (افتراضي 15 دقيقة) |
| التهيئة الأولى | `POST /auth/bootstrap-admin` مشروط بتوكن بيئة وبألا يوجد حساب بكلمة مرور محلية بعد؛ لا كلمة افتراضية في المستودع |

تصنيف الأخطاء موحّد برموز (`INVALID_CREDENTIALS` دون تمييز تسريب وجود الحساب، ‏`ACCOUNT_LOCKED`، ‏`ACCOUNT_DISABLED`، ‏`WEAK_PASSWORD`...) ولا تُرجع أي تفاصيل تجزئة أو توكن.

## 3. نموذج البيانات

| الكائن | المضمون |
|---|---|
| `core.app_users` (موسع) | `password_hash`, `password_changed_at`, `must_change_password`, `failed_login_count`, `locked_until`, `account_status` ‏(ACTIVE/SUSPENDED/DEACTIVATED)، `mfa_enabled`, `mfa_secret_ciphertext` |
| `security.sessions` | جلسات FULL/MFA_PENDING بمhash التوكن وتواريخ الإنشاء/الانتهاء/الإبطال وآخر نشاط |
| `security.login_attempts` | سجل محاولات الدخول بكل نتائجها |
| `security.password_resets` | توكنات الاستعادة أحادية الاستخدام |
| `core.user_roles` (موسع) | تواريخ فعالية `effective_from/to` وسبب المنح `grant_reason` إضافة للنطاق (منظمة/وحدة/منشأة) |
| `security.matrix_versions` | نسخ المصفوفة وحالة اعتمادها (v1.0‏: DRAFT) |
| `security.screens` + `role_screens` | كتالوج الشاشات وظهورها لكل دور (تغذية واجهات Phase 7) |
| `core.roles` / `core.permissions` / `role_permissions` | 22 دوراً وظيفياً Draft وصلاحيات دقيقة `module.action` |

## 4. المصفوفة v1.0 ‏(DRAFT)

- 22 دوراً وظيفياً مأخوذة من وثيقة المالك، موسومة كلها في `role_name_en` بعبارة **DRAFT — PENDING INSTITUTIONAL APPROVAL**، مع صف نسخة DRAFT في `matrix_versions`. لم تُخترع أي سلطات قانونية أو تفويضات.
- صلاحيات دقيقة (VIEW/CREATE/UPDATE/DELETE/SUBMIT/REVIEW/APPROVE) لكل وحدة (15 وحدة × 7 أفعال) + أكواد إدارية خاصة (`security.users.manage`, `security.roles.assign`...).
- أزواج SoD الثمانية مزروعة **غير مفعّلة** (`is_active=false`) حتى الاعتماد المؤسسي؛ كشف التعارض قبل الحفظ يعمل ضد القواعد المفعّلة وضد التصعيد الذاتي.
- تواريخ الفعالية تُحترم عند تحميل الصلاحيات الفعلية في الخلفية، وتبقى القيود التاريخية محفوظة (`revoked_at`).

## 5. طبقات الإنفاذ

1. **الوسيطة** تفرض جلسة FULL صالحة على كل مسار عدا قائمة عامة صريحة (health/live، والدخول، والاستعادة، والبووتستراب).
2. **الحارس العام** deny-by-default: عام ← مصادق فقط ← صلاحية مطلوبة؛ غياب البيانات = رفض.
3. **المشغّل/الخدمات** داخل معاملة فاعل واحدة: إنفاذ النطاق والموارد عبر دوال قاعدة البيانات، وتسجيل الإجراء في سجل append-only، وكشف تعارضات الإسناد قبل الحفظ.
4. **قاعدة البيانات**: دور تشغيل `sbdma_app` بلا DML مباشر (كتابة عبر الدوال والمسارات الممنوحة بعناية)، RLS أولية على سجل الإجراءات مشروطة بسياق الفاعل.

## 6. متغيرات البيئة

| المتغير | الافتراضي | المعنى |
|---|---|---|
| `AUTH_SESSION_TTL_MINUTES` | 480 | عمر الجلسة |
| `AUTH_LOCKOUT_THRESHOLD` / `AUTH_LOCKOUT_MINUTES` | 5 / 15 | قفل الحساب |
| `AUTH_PASSWORD_RESET_TTL_MINUTES` | 60 | عمر توكن الاستعادة |
| `AUTH_MFA_ENCRYPTION_KEY` | — | مفتاح AES-256 ‏(hex 64) لتشفير أسرار TOTP؛ مطلوب فقط عند استعمال MFA |
| `AUTH_BOOTSTRAP_TOKEN` | — | توكن تهيئة المدير الأول؛ غيابه يعطل المسار |

## 7. واجهات API

الوثائق التفصيلية في عقد OpenAPI المحدث (`contracts/SBDMA_API_v1.0.openapi.yaml`، مسارات `/auth/*` و`/security/*`) وملخصها:

- `POST /auth/login` (+ `/login/mfa`)، ‏`POST /auth/logout`، ‏`POST /auth/change-password`
- `POST /auth/mfa/enroll|confirm|disable`، ‏`POST /auth/password-reset/redeem`، ‏`POST /auth/bootstrap-admin`
- إدارة: `POST/GET /security/users`، ‏`GET /security/users/{id}/effective-permissions`، ‏`POST /security/users/{id}/roles` (+ revoke)، ‏`PATCH /security/users/{id}/status`، ‏`POST /security/users/{id}/password-reset`
- أدوار ومصفوفة: `GET/POST /security/roles`، ‏`POST /security/roles/{id}/permissions`، ‏`GET /security/matrix/screens|role-screens/{roleCode}|versions`

**الشاشات:** كتالوج الشاشات وربط الأدوار بها مزروعان في قاعدة البيانات وتكشفهما واجهات الإدارة أعلاه؛ الواجهات المرئية نفسها تستهلكهما في Phase 7 (PWA) — لا شاشات وهمية قبلها.

### انفاذ ملاحظة

التحقق المثبت لهذه المعمارية: 43 اختبار Jest + 11 اختبار منح/RLS + 10 اختبارات مخطط + إقلاع HTTP كامل (16 خطوة) + CI أخضر — تفصيلها في `PHASE_4_REPORT.md`.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
