# Source Provenance

**Purpose:** record where each canonical artifact came from, so lineage can be
audited without relying on memory or folder names.

All hashes are SHA-256. The full manifest is in
`FILE_MANIFEST_SHA256.txt`. Original archives are preserved in
`09_Reports_And_Documentation/_Source_Archives/`.

---

## 1. Governance

| Canonical artifact | Original source | Hash (first 16) |
|---|---|---|
| `00_Project_Standards/MASTER_PROJECT.txt` | `D:\SBDMA\MASTER PROJECT.txt` | `D3C6D46557841131` |
| `00_Project_Standards/MASTER_PROJECT_ADDENDUM_AR.txt` | Original Arabic `.txt` in `D:\SBDMA` (mangled filename) | `1DD2718A971A89CF` |

The mandatory Standard V2.0 has no source because it was never supplied.

---

## 2. Database

| Canonical artifact | Original source | Hash (first 16) |
|---|---|---|
| `01_Database/Schema/SBDMA_Database_Schema_v2.1.sql` | `_staging/_sbz/SBDMA_Execution_Package_v2.1/` | `0D174581A6846687` |
| `01_Database/Schema/SBDMA_Database_Schema_v2.0.sql` | `_staging/_sbz/SBDMA_Database_Schema_v2.sql` | `EF1EA96F862D39C3` |
| `01_Database/Migrations/SBDMA_Database_Migration_v2.0_to_v2.1.sql` | `_staging/_sbz/SBDMA_Execution_Package_v2.1/` | `91F4585DECA875CD` |
| `01_Database/ERD/SBDMA_ERD_v2.1.md` | `_staging/_sbz/SBDMA_Execution_Package_v2.1/` | `CFFD394C394419B0` |
| `01_Database/ERD/SBDMA_Logical_ERD_v1.md` | `_staging/extracted/SBDMA/` | `58B0E343C65E90E8` |
| `01_Database/Reviews/SBDMA_Database_Technical_Review_v1.docx` | `_staging/_sbz/SBDMA_Foundation_Documents_v1/` | `53DD035D4C9B9008` |

---

## 3. Architecture and engine

| Canonical artifact | Original source | Hash (first 16) |
|---|---|---|
| `02_Architecture/API/SBDMA_Application_Services_API_Contract_v1.0.md` | `_staging/_sbz/SBDMA_Application_Services_API_v1.0_Package/` | `ADC66285EC2A3F62` |
| `02_Architecture/API/SBDMA_API_v1.0.openapi.yaml` | same package | `051A5355A2C0B1C4` |
| `02_Architecture/API/SBDMA_API_Permissions_Catalog_v1.0.json` | same package | `9CE1B2C28A5B82FA` |
| `02_Architecture/Workflow/SBDMA_Workflow_Blueprint_v1.docx` | `_staging/_sbz/SBDMA_Execution_Package_v2.1/` | `A88301FFE3D409DE` |
| `02_Architecture/Regulatory/SBDMA_Regulatory_Engine_Blueprint_v1.docx` | `_staging/_sbz/SBDMA_Foundation_Documents_v1/` | `B35BCC2BD79C5A9C` |
| `02_Architecture/Regulatory/SBDMA_Regulatory_Rules_Catalog_v1.docx` | `_staging/_sbz/SBDMA_Execution_Package_v2.1/` | `0CFA66158A1BA14F` |
| `03_Core_Transaction_Engine/SBDMA_Core_Transaction_Engine_v1.0.sql` | `_staging/_sbz/SBDMA_Core_Transaction_Engine_v1.0_Package/` | `CE3103FDFDE236D9` |
| `03_Core_Transaction_Engine/SBDMA_Core_Transaction_Engine_v1.0.md` | same package | `68305C5A83904404` |

---

## 4. Security and testing

| Canonical artifact | Original source | Hash (first 16) |
|---|---|---|
| `05_Security_Authorization/Database/SBDMA_Security_Database_Extension_v1.0.sql` | `_staging/SBDMA_Security_Database_Extension_v1.0.sql` | `AB33454D30589D49` |
| `05_Security_Authorization/Database/SBDMA_Authorization_Engine_v1.0.sql` | `_staging/SBDMA_Authorization_Engine_v1.0.sql` | `B0377E600A9EDD51` |
| `05_Security_Authorization/Database/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql` | `_staging/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql` | `F6ABFB1906EA78AE` |
| `06_Testing_Validation/Plans/SBDMA_Core_Transaction_Engine_Test_Plan_v1.0.md` | `_staging/_sbz/SBDMA_Core_Transaction_Engine_v1.0_Package/` | `FAFFBE4D49992A2C` |
| `06_Testing_Validation/Plans/SBDMA_v2.1_Technical_Validation_Plan.md` | `_staging/_sbz/SBDMA_Execution_Package_v2.1/` | `58E137653C51CBA3` |

---

## 5. Packages and archives

| Canonical package | Original source |
|---|---|
| `04_Backend_API/SBDMA_Backend_Services_v1.0/` | `_staging/_sbz/SBDMA_Backend_Services_v1.0_Package/` |
| `04_Backend_API/SBDMA_Authorization_Integration_Backend_v1.0/` | `_staging/extracted/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0/.../backend/` |
| `05_Security_Authorization/Packages/SBDMA_Authorization_Engine_v1.0/` | `_staging/extracted/SBDMA_Authorization_Engine_v1.0/` |
| `05_Security_Authorization/Packages/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0/` | corresponding package (docs/tests only) |
| `06_Testing_Validation/Authorization_Integration_Test_Environment_v1.0/` | corresponding package |
| `_Source_Archives/*.zip` | `D:\SBDMA\SBDMA FILE.zip`, `_staging/SBDMA.zip`, and nested package ZIPs |

---

## 6. Duplicate selection

The canonical files above were selected from the package with the clearest
version authority. Every selected file is byte-identical to the other copies of
the same content, as verified by SHA-256. No content was altered during copying.

---

## 7. Integrity statement

- Original files were not edited.
- Original archives were not re-created.
- Copies were verified against their sources.
- The test harness's six recorded hashes still match after copying.
