# 02 — Architecture

This folder contains design contracts and draft regulatory/workflow blueprints.

## Contents

| Path | Purpose | Status |
|---|---|---|
| `API/SBDMA_Application_Services_API_Contract_v1.0.md` | Canonical application-service and API contract | Design baseline; broader than the OpenAPI file |
| `API/SBDMA_API_v1.0.openapi.yaml` | Machine-readable OpenAPI contract | Partial: **15 paths / 15 operations** |
| `API/SBDMA_API_Permissions_Catalog_v1.0.json` | Permission-code catalogue | **90 permission codes**; not approved or seeded |
| `Workflow/SBDMA_Workflow_Blueprint_v1.docx` | Draft workflow and approval blueprint | Draft for institutional approval |
| `Regulatory/SBDMA_Regulatory_Engine_Blueprint_v1.docx` | Draft regulatory-engine architecture | Draft for institutional approval |
| `Regulatory/SBDMA_Regulatory_Rules_Catalog_v1.docx` | Draft rule catalogue | Draft; legal references and approval authorities are blank |

## Important

- The API contract is the design authority; the OpenAPI file does not yet cover
  the contract's full endpoint surface.
- Permission codes are a candidate catalogue only. No approved role matrix,
  role-permission mapping, or SoD rule set has been supplied.
- Workflow and regulatory documents are **drafts**. They are not law, policy, or
  approved institutional decisions.
- Do not implement endpoints directly from the OpenAPI file without reconciling
  it against the contract and the actual SQL function signatures.
