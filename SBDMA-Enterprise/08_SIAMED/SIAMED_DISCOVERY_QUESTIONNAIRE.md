# SIAMED Discovery Questionnaire

**Purpose:** collect the minimum verified facts needed to design a real,
read-only import layer. Do not answer with assumptions. Attach evidence where
possible.

**Status:** NOT STARTED — awaiting project owner / SIAMED owner.

---

## A. Ownership and authorization

1. Who owns SIAMED and who can authorize read-only access?
2. What is the legal or administrative basis for extracting SIAMED data into
   SBDMA?
3. Who is the named technical contact for SIAMED?
4. Is there a data-sharing agreement, confidentiality agreement, or access
   approval document?
5. What data may SBDMA store, how long, and for what purposes?

## B. Source technology

6. What DBMS/application technology does SIAMED use (e.g. Oracle, SQL Server,
   PostgreSQL, MySQL, DBF/FoxPro, custom file store)?
7. What is the SIAMED version and deployment model (on-premises, hosted, other)?
8. Is there an authorized API, reporting database, read replica, or only file
   exports?
9. What network path is available (VPN, private link, SFTP, physical media)?
10. What authentication method is permitted (service account, certificate,
    token, other)?

## C. Export format and schema

11. Provide one complete, authorized sample export with all record types.
12. What is the file format (CSV, Excel, XML, JSON, DBF, SQL dump, other)?
13. What is the character encoding (UTF-8, Windows-1256, other)?
14. What are the delimiter, quoting, date, time, and decimal conventions?
15. What is the full field list, data type, nullability, and maximum length for
    each record type?
16. Which fields are mandatory, derived, or free text?
17. What are the primary keys, natural keys, and relationships between record
    types?
18. How are deletions, corrections, and historical versions represented?
19. Is there a stable change timestamp or sequence number for incremental
    extraction?
20. What is the expected volume (rows and bytes) for a full and incremental
    load?

## D. Data quality and mapping

21. Which identifiers are stable and unique (registration number, product ID,
    manufacturer ID, importer ID)?
22. Are there duplicate or merged registration records? How are they handled?
23. What reference lists does SIAMED use (countries, dosage forms, routes,
    units, statuses)?
24. What are the known data-quality problems (missing values, inconsistent
    names, legacy encodings, orphan rows)?
25. Which SBDMA fields can be mapped automatically, and which require human
    review?
26. What reconciliation rules are acceptable when SIAMED and SBDMA disagree?

## E. Operations and security

27. How often should the import run?
28. What is the acceptable freshness/staleness threshold?
29. Who monitors failed imports and who resolves them?
30. What is the rollback procedure for a bad batch?
31. How will imported data be protected at rest and in transit?
32. Who can view imported personal or commercial data?
33. What audit evidence must be retained for each import batch?
34. What are the acceptance criteria for the first pilot import?

## F. Read-only guarantee

35. Confirm in writing that SBDMA will have no write, update, delete, or
    schema-change permission on SIAMED.
36. Confirm how that restriction will be enforced at the database/API level,
    not only by application convention.

---

## Required attachments

- [ ] Written access authorization
- [ ] One full sample export (sanitized if necessary)
- [ ] Field dictionary / schema documentation
- [ ] Reference-list extracts
- [ ] Volume estimate
- [ ] Named technical contact
- [ ] Data-protection decision
