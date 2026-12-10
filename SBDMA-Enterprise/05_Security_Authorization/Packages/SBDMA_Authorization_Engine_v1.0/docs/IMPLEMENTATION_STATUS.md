# Implementation status

| Area | Status |
|---|---|
| Permission lookup from database | Implemented in SQL function |
| Active local account and active staff check | Implemented in SQL function |
| Organization scope | Implemented in SQL function |
| Organizational-unit descendant scope | Implemented in SQL function |
| Exact facility scope | Implemented in SQL function |
| SoD action history schema | Implemented |
| SoD blocking check | Implemented against completed action history |
| NestJS authorization service | Implemented as integration component |
| Global-scope NestJS guard | Implemented |
| Domain resource resolvers | Not implemented; requires per-module schema mapping |
| Transaction command integration | Not completed for existing engine commands |
| Approved SoD policy data | Not supplied / not seeded |
| Provider authentication adapter | Out of scope for this step |
| PostgreSQL integration tests | Not run |

The package must not be described as production-ready until the incomplete items above are closed.
