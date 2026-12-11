#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
================================================================================
الهيئة العليا للأدوية والمستلزمات الطبية (المركز الرئيس - عدن)
SBDMA - SIAMED FoxPro (.DBF) -> PostgreSQL / Supabase ETL Pipeline
================================================================================
الوظائف الرئيسية:
1. قراءة ملفات FoxPro / Visual FoxPro (.DBF) الصادرة من نظام سياميد (SIAMED)
   مع تخطي السجلات المحذوفة منطقياً (*) وتحويل الترميز العربي تلقائياً
   من Windows-1256 (cp1256) إلى UTF-8 (يدعم مكتبة dbfread + قارئ مدمج بديل).
2. وضع الفحص (--inspect): عرض أسماء الحقول وأنواعها وعينة عربية مقروءة قبل الاستيراد.
3. وضع التحويل (--export-csv): تحويل أي ملف DBF مباشرة إلى CSV بترميز UTF-8-BOM لفتحه في Excel.
4. وضع الاستيراد المرحلي (Dry-Run Staging):
   - حساب بصمة SHA-256 للملف وتسجيل دفعة جديدة في etl_import_batches.
   - ترجمة أكواد سياميد القديمة عبر etl_code_mappings و ref_dosage_forms و ref_routes_of_admin.
   - فحص كل صف (الحقول الإلزامية، التواريخ، تكرار رقم التسجيل، وجود المصنّع والوكيل في الجداول المرجعية).
   - ضخ الصفوف مع نتائج الفحص (VALID / ERROR) والإجراء المتوقع (INSERT / UPDATE) في stg_siamed_products.
   - توليد ملف CSV تلقائي بالأخطاء إن وجدت لمراجعتها من قِبل قسم التسجيل.
5. وضع الاعتماد (--commit): تشغيل دالة fn_commit_siamed_products_batch(p_batch_id)
   لتحديث/إضافة الأصناف في mdm.product_registrations بنظام Upsert الآمن فقط عند خلو الدفعة من الأخطاء.

المتطلبات (اختيارياً للاتصال بقاعدة البيانات):
    pip install "psycopg[binary]" dbfread

أمثلة التشغيل:
    # 1) فحص هيكل ملف FoxPro ومعاينة النصوص العربية
    python siamed_dbf_etl.py --inspect PRODUCTS.DBF --encoding cp1256

    # 2) تحويل ملف DBF إلى CSV عربي متوافق مع Excel
    python siamed_dbf_etl.py --export-csv PRODUCTS.DBF --out products_utf8.csv

    # 3) فحص وضخ البيانات في جدول التجهيز stg_siamed_products (Dry-Run بدون اعتماد نهائي)
    python siamed_dbf_etl.py --input PRODUCTS.DBF --dsn "postgresql://user:pass@host:5432/sbdma" --user "فريق التسجيل"

    # 4) الضخ والاعتماد النهائي التلقائي (إذا كانت الأخطاء = 0)
    python siamed_dbf_etl.py --input PRODUCTS.DBF --dsn "postgresql://user:pass@host:5432/sbdma" --user "فريق التسجيل" --commit
================================================================================
"""

from __future__ import annotations

import argparse
import csv
import datetime
import hashlib
import json
import os
import re
import struct
import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

# محاولة استيراد dbfread (اختياري - يوجد قارئ مدمج بديل في حال عدم تثبيتها)
try:
    from dbfread import DBF as DbfReadTable  # type: ignore
    HAS_DBFREAD = True
except ImportError:
    HAS_DBFREAD = False

# محاولة استيراد psycopg3 أو psycopg2 للاتصال بقاعدة بيانات PostgreSQL / Supabase
PSYCOPG_DRIVER = None
try:
    import psycopg  # type: ignore
    from psycopg.types.json import Jsonb  # type: ignore
    PSYCOPG_DRIVER = "psycopg3"
except ImportError:
    try:
        import psycopg2  # type: ignore
        import psycopg2.extras  # type: ignore
        PSYCOPG_DRIVER = "psycopg2"
    except ImportError:
        PSYCOPG_DRIVER = None


# ==============================================================================
# 1. إعدادات المطابقة الافتراضية (تُستبدل بملف siamed_column_map.json إن وجد)
# ==============================================================================
DEFAULT_COLUMN_MAP: Dict[str, Any] = {
    "default_encoding": "cp1256",
    "columns": {
        "siamed_reg_no": ["REG_NO", "REGNO", "REGNUM", "SIAMED_REG_NO"],
        "siamed_prod_id": ["PROD_ID", "PRODID", "CODE", "SIAMED_PROD_ID"],
        "trade_name": ["TRADE_NAME", "TRADENAME", "BRANDNAME", "DRUGNAME"],
        "generic_name_inn": ["GENERIC", "GEN_NAME", "GENNAME", "INN", "GENERIC_NAME_INN"],
        "dosage_form_code": ["DOS_FORM", "DOSFORM", "FORM_CODE", "DOSAGE_FORM_CODE"],
        "strength_display": ["STRENGTH", "CONC", "DOSE", "STRENGTH_DISPLAY"],
        "pack_size": ["PACK_SIZE", "PACKSIZE", "PACKING", "PACK"],
        "route_code": ["ROUTE", "ROUTE_CODE", "ADMINROUTE"],
        "atc_code": ["ATC_CODE", "ATCCODE", "ATC"],
        "siamed_mfg_id": ["MFG_ID", "MFG_CODE", "MFGCODE", "MANUF_ID", "SIAMED_MFG_ID"],
        "mah_name": ["MAH_NAME", "MAH", "HOLDER"],
        "siamed_agent_id": ["AGENT_ID", "AGT_CODE", "IMPORTER_ID", "IMPCODE", "SIAMED_AGENT_ID"],
        "reg_date_raw": ["REG_DATE", "REGDATE", "ISSUE_DATE"],
        "reg_expiry_date_raw": ["EXP_DATE", "EXPDATE", "VALID_TO", "REG_EXPIRY_DATE"],
        "reg_status_raw": ["REG_STATUS", "STATUS", "REGSTATUS"],
        "storage_conditions": ["STORAGE", "STORAGE_CONDITIONS", "STOR_COND"],
        "is_cold_chain_raw": ["COLD_CHAIN", "IS_COLD", "COLDCHAIN", "IS_COLD_CHAIN"],
        "prescription_type_raw": ["RX_TYPE", "PRESC_TYPE", "DISP_CLASS", "PRESCRIPTION_TYPE"],
    },
    "status_fallback_map": {
        "REGISTERED": "REGISTERED",
        "ACTIVE": "REGISTERED",
        "VALID": "REGISTERED",
        "مسجل": "REGISTERED",
        "ساري": "REGISTERED",
        "سارٍ": "REGISTERED",
        "UNDER_RENEWAL": "UNDER_RENEWAL",
        "RENEWAL": "UNDER_RENEWAL",
        "قيد التجديد": "UNDER_RENEWAL",
        "SUSPENDED": "SUSPENDED",
        "موقوف": "SUSPENDED",
        "CANCELLED": "CANCELLED",
        "REVOKED": "CANCELLED",
        "ملغى": "CANCELLED",
        "ملغي": "CANCELLED",
        "EXPIRED": "EXPIRED",
        "منتهي": "EXPIRED",
        "منتهٍ": "EXPIRED",
    },
}

VALID_REG_STATUSES = {"REGISTERED", "UNDER_RENEWAL", "SUSPENDED", "CANCELLED", "EXPIRED"}
VALID_RX_TYPES = {"POM", "OTC", "CONTROLLED", "HOSPITAL_ONLY"}


# ==============================================================================
# 2. قارئ ملفات FoxPro (.DBF) مع دعم Windows-1256 (cp1256) وقارئ مدمج احتياطي
# ==============================================================================
@dataclass
class DbfFieldMeta:
    name: str
    field_type: str
    length: int
    decimal_count: int


def normalize_text(val: Any) -> str:
    """تنظيف النصوص العربية والإنجليزية وإزالة محارف التحكم والمسافات الزائدة."""
    if val is None:
        return ""
    if isinstance(val, (datetime.date, datetime.datetime)):
        return val.strftime("%Y-%m-%d")
    text = str(val)
    # إزالة محارف Null أو تحكم غير مرئية قد تبقى من FoxPro
    text = text.replace("\x00", "").strip()
    text = unicodedata.normalize("NFC", text)
    # توحيد المسافات المتعددة إلى مسافة واحدة
    text = re.sub(r"\s+", " ", text)
    return text


def read_dbf_pure_python(filepath: Path, encoding: str = "cp1256") -> Tuple[List[DbfFieldMeta], List[Dict[str, Any]]]:
    """
    قارئ بايثون نقي لملفات dBASE III+ / FoxPro / Visual FoxPro (.DBF).
    يُستخدم تلقائياً في حال عدم تثبيت مكتبة dbfread.
    يتخطى السجلات المحذوفة منطقياً في FoxPro (العلامة 0x2A '*').
    """
    fields: List[DbfFieldMeta] = []
    records: List[Dict[str, Any]] = []

    with open(filepath, "rb") as f:
        header = f.read(32)
        if len(header) < 32:
            raise ValueError(f"ملف DBF غير صالح أو تالف: {filepath}")

        version_byte = header[0]
        num_records = struct.unpack("<I", header[4:8])[0]
        header_len = struct.unpack("<H", header[8:10])[0]
        record_len = struct.unpack("<H", header[10:12])[0]

        # قراءة تعريفات الحقول (كل حقل 32 بايت حتى علامة النهاية 0x0D)
        while True:
            first_byte = f.read(1)
            if not first_byte or first_byte == b"\x0d":
                break
            desc = first_byte + f.read(31)
            if len(desc) < 32:
                break
            raw_name = desc[0:11].split(b"\x00", 1)[0]
            name = raw_name.decode("ascii", errors="ignore").strip()
            ftype = chr(desc[11])
            flen = desc[16]
            fdec = desc[17]
            fields.append(DbfFieldMeta(name=name, field_type=ftype, length=flen, decimal_count=fdec))

        # الانتقال إلى بداية السجلات (يتخطى FoxPro backlink 263 بايت تلقائياً باستخدام header_len)
        f.seek(header_len)

        for _ in range(num_records):
            rec_bytes = f.read(record_len)
            if not rec_bytes or len(rec_bytes) < record_len:
                break
            # علامة نهاية الملف 0x1A
            if rec_bytes[0:1] == b"\x1a":
                break
            # تخطي السجلات المحذوفة منطقياً في FoxPro ('*')
            if rec_bytes[0:1] == b"*":
                continue

            pos = 1
            row: Dict[str, Any] = {}
            for fld in fields:
                raw_val = rec_bytes[pos : pos + fld.length]
                pos += fld.length

                if fld.field_type == "C":  # Character
                    val = normalize_text(raw_val.decode(encoding, errors="replace"))
                elif fld.field_type == "D":  # Date (YYYYMMDD)
                    ds = raw_val.decode("ascii", errors="ignore").strip()
                    if len(ds) == 8 and ds.isdigit():
                        val = f"{ds[0:4]}-{ds[4:6]}-{ds[6:8]}"
                    else:
                        val = ""
                elif fld.field_type in ("N", "F"):  # Numeric / Float
                    ns = raw_val.decode("ascii", errors="ignore").strip()
                    val = ns
                elif fld.field_type == "L":  # Logical
                    ls = raw_val.decode("ascii", errors="ignore").strip().upper()
                    val = "YES" if ls in ("T", "Y", "1") else ("NO" if ls in ("F", "N", "0") else "")
                elif fld.field_type == "I" and fld.length == 4:  # Visual FoxPro 4-byte Integer
                    val = str(struct.unpack("<i", raw_val)[0])
                elif fld.field_type == "M":  # Memo pointer (يتطلب ملف .FPT مرفق عبر dbfread)
                    val = ""
                else:
                    val = normalize_text(raw_val.decode(encoding, errors="replace"))

                row[fld.name] = val
            records.append(row)

    return fields, records


def read_source_records(filepath: Path, encoding: str = "cp1256") -> Tuple[List[DbfFieldMeta], List[Dict[str, Any]]]:
    """
    قراءة السجلات من ملف FoxPro (.DBF) أو (.CSV) مع تحويل الترميز إلى UTF-8.
    """
    ext = filepath.suffix.lower()
    if ext == ".csv":
        read_enc = "utf-8-sig" if encoding.lower() in ("utf-8", "utf8", "utf-8-sig") else encoding
        with open(filepath, "r", encoding=read_enc, newline="") as f:
            reader = csv.DictReader(f)
            field_names = reader.fieldnames or []
            meta = [DbfFieldMeta(name=fn.strip(), field_type="C", length=255, decimal_count=0) for fn in field_names]
            rows = [{k.strip(): normalize_text(v) for k, v in r.items() if k is not None} for r in reader]
            return meta, rows

    if ext != ".dbf":
        raise ValueError(f"صيغة الملف غير مدعومة ({ext}). يُرجى استخدام ملف .DBF أو .CSV.")

    if HAS_DBFREAD:
        table = DbfReadTable(
            str(filepath),
            encoding=encoding,
            char_decode_errors="replace",
            ignore_missing_memofile=True,
            load=False,
        )
        meta = [
            DbfFieldMeta(name=fld.name, field_type=fld.type, length=fld.length, decimal_count=fld.decimal_count)
            for fld in table.fields
        ]
        rows: List[Dict[str, Any]] = []
        for rec in table:
            cleaned = {}
            for k, v in rec.items():
                if isinstance(v, bool):
                    cleaned[k] = "YES" if v else "NO"
                else:
                    cleaned[k] = normalize_text(v)
            rows.append(cleaned)
        return meta, rows

    # القارئ البديل المدمج في حال عدم تثبيت dbfread
    return read_dbf_pure_python(filepath, encoding=encoding)


# ==============================================================================
# 3. أدوات التحويل والتطبيع والتحقق (Validation & Normalization)
# ==============================================================================
def compute_sha256(filepath: Path) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_flexible_date(raw_val: str) -> Optional[str]:
    """تحويل صيغ التواريخ الشائعة في سياميد/إكسل إلى صيغة ISO (YYYY-MM-DD)."""
    s = normalize_text(raw_val)
    if not s:
        return None

    # YYYYMMDD (صيغة FoxPro الخام)
    if re.fullmatch(r"\d{8}", s):
        try:
            dt = datetime.datetime.strptime(s, "%Y%m%d").date()
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            return None

    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%m/%d/%Y"):
        try:
            dt = datetime.datetime.strptime(s, fmt).date()
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def resolve_column_value(row_upper_keys: Dict[str, str], candidates: List[str]) -> str:
    for cand in candidates:
        key = cand.upper().strip()
        if key in row_upper_keys and row_upper_keys[key] != "":
            return row_upper_keys[key]
    return ""


def normalize_cold_chain(raw_val: str, storage_cond: str = "") -> str:
    s = normalize_text(raw_val).upper()
    if s in ("YES", "Y", "TRUE", "T", "1", "نعم"):
        return "YES"
    if s in ("NO", "N", "FALSE", "F", "0", "لا"):
        return "NO"
    # استنتاج ذكي إذا كانت ظروف التخزين تذكر 2-8 درجات مئوية
    if re.search(r"2\s*[-–]\s*8|REFRIGERAT|تبريد|ثلاجة", storage_cond, flags=re.IGNORECASE):
        return "YES"
    return "NO"


def load_mapping_config(map_path: Optional[Path]) -> Dict[str, Any]:
    if map_path and map_path.exists():
        with open(map_path, "r", encoding="utf-8") as f:
            return json.load(f)
    default_local = Path(__file__).parent / "siamed_column_map.json"
    if default_local.exists():
        with open(default_local, "r", encoding="utf-8") as f:
            return json.load(f)
    return DEFAULT_COLUMN_MAP


@dataclass
class ReferenceContext:
    """البيانات المرجعية المحمّلة من PostgreSQL للتحقق السريع قبل الضخ."""
    code_mappings: Dict[Tuple[str, str], str]       # (DOMAIN, RAW_UPPER) -> TARGET_CODE
    valid_dosage_forms: Dict[str, str]              # UPPER(code or siamed_code) -> form_code
    valid_routes: Dict[str, str]                    # UPPER(code or siamed_code) -> route_code
    known_mfg_ids: set                              # mdm.manufacturers.siamed_mfg_id
    known_agent_ids: set                            # mdm.importers.siamed_agent_id
    existing_reg_nos: set                           # mdm.product_registrations.siamed_reg_no


def map_and_validate_rows(
    raw_rows: List[Dict[str, Any]],
    cfg: Dict[str, Any],
    ref_ctx: ReferenceContext,
) -> Tuple[List[Dict[str, Any]], Dict[str, int]]:
    """
    تحويل الصفوف الخام إلى هيكل stg_siamed_products وفحص كل صف بدقة قبل الإدخال.
    """
    col_map: Dict[str, List[str]] = cfg.get("columns", DEFAULT_COLUMN_MAP["columns"])
    status_fallback: Dict[str, str] = {
        k.upper(): v for k, v in cfg.get("status_fallback_map", DEFAULT_COLUMN_MAP["status_fallback_map"]).items()
    }

    staged_rows: List[Dict[str, Any]] = []
    seen_reg_nos_in_file: Dict[str, int] = {}
    stats = {"total": 0, "valid": 0, "error": 0, "planned_insert": 0, "planned_update": 0}

    def lookup_code(domain: str, raw: str, direct_dict: Optional[Dict[str, str]] = None) -> str:
        val = normalize_text(raw)
        if not val:
            return ""
        key_up = val.upper()
        # 1) جدول الترجمة المخصص etl_code_mappings
        if (domain, key_up) in ref_ctx.code_mappings:
            return ref_ctx.code_mappings[(domain, key_up)]
        # 2) الجداول المرجعية المباشرة (ref_dosage_forms / ref_routes_of_admin)
        if direct_dict and key_up in direct_dict:
            return direct_dict[key_up]
        return key_up

    for idx, raw in enumerate(raw_rows, start=1):
        stats["total"] += 1
        row_upper = {k.upper().strip(): normalize_text(v) for k, v in raw.items()}

        siamed_reg_no = resolve_column_value(row_upper, col_map["siamed_reg_no"])
        siamed_prod_id = resolve_column_value(row_upper, col_map["siamed_prod_id"])
        trade_name = resolve_column_value(row_upper, col_map["trade_name"])
        generic_name_inn = resolve_column_value(row_upper, col_map["generic_name_inn"])
        dosage_raw = resolve_column_value(row_upper, col_map["dosage_form_code"])
        strength_display = resolve_column_value(row_upper, col_map["strength_display"])
        pack_size = resolve_column_value(row_upper, col_map["pack_size"])
        route_raw = resolve_column_value(row_upper, col_map["route_code"])
        atc_code = resolve_column_value(row_upper, col_map["atc_code"]).upper()
        siamed_mfg_id = resolve_column_value(row_upper, col_map["siamed_mfg_id"])
        mah_name = resolve_column_value(row_upper, col_map["mah_name"])
        siamed_agent_id = resolve_column_value(row_upper, col_map["siamed_agent_id"])
        reg_date_in = resolve_column_value(row_upper, col_map["reg_date_raw"])
        exp_date_in = resolve_column_value(row_upper, col_map["reg_expiry_date_raw"])
        status_in = resolve_column_value(row_upper, col_map["reg_status_raw"])
        storage_conditions = resolve_column_value(row_upper, col_map["storage_conditions"])
        cold_in = resolve_column_value(row_upper, col_map["is_cold_chain_raw"])
        rx_in = resolve_column_value(row_upper, col_map["prescription_type_raw"]).upper() or "POM"

        # ترجمة الأكواد عبر etl_code_mappings والقوائم المرجعية
        dosage_form_code = lookup_code("DOSAGE_FORM", dosage_raw, ref_ctx.valid_dosage_forms)
        route_code = lookup_code("ROUTE", route_raw, ref_ctx.valid_routes) if route_raw else ""

        reg_status_mapped = lookup_code("REG_STATUS", status_in)
        if reg_status_mapped not in VALID_REG_STATUSES and status_in.upper() in status_fallback:
            reg_status_mapped = status_fallback[status_in.upper()]

        reg_date_iso = parse_flexible_date(reg_date_in)
        exp_date_iso = parse_flexible_date(exp_date_in)
        is_cold_chain = normalize_cold_chain(cold_in, storage_conditions)

        # قائمة أخطاء الفحص
        errors: List[Dict[str, str]] = []

        # 1) الحقول الإلزامية
        required_checks = [
            ("siamed_reg_no", siamed_reg_no, "رقم التسجيل (siamed_reg_no) مفقود"),
            ("trade_name", trade_name, "الاسم التجاري (trade_name) مفقود"),
            ("generic_name_inn", generic_name_inn, "الاسم العلمي العام (generic_name_inn) مفقود"),
            ("dosage_form_code", dosage_form_code, "الشكل الصيدلاني (dosage_form_code) مفقود"),
            ("strength_display", strength_display, "التركيز (strength_display) مفقود"),
            ("pack_size", pack_size, "حجم العبوة (pack_size) مفقود"),
            ("siamed_mfg_id", siamed_mfg_id, "كود الشركة المصنعة (siamed_mfg_id) مفقود"),
            ("siamed_agent_id", siamed_agent_id, "كود الوكيل المستورد (siamed_agent_id) مفقود"),
        ]
        for fld, val, msg in required_checks:
            if not val:
                errors.append({"field": fld, "error": msg})

        # 2) فحص تكرار رقم التسجيل داخل نفس الملف
        if siamed_reg_no:
            if siamed_reg_no in seen_reg_nos_in_file:
                errors.append({
                    "field": "siamed_reg_no",
                    "error": f"تكرار رقم التسجيل ({siamed_reg_no}) داخل نفس الملف (سبق وروده في الصف {seen_reg_nos_in_file[siamed_reg_no]})",
                })
            else:
                seen_reg_nos_in_file[siamed_reg_no] = idx

        # 3) فحص التواريخ وترتيبها المنطقي
        if not reg_date_iso:
            errors.append({"field": "reg_date_raw", "error": f"صيغة تاريخ التسجيل غير صالحة: '{reg_date_in}'"})
        if not exp_date_iso:
            errors.append({"field": "reg_expiry_date_raw", "error": f"صيغة تاريخ انتهاء التسجيل غير صالحة: '{exp_date_in}'"})
        if reg_date_iso and exp_date_iso and exp_date_iso < reg_date_iso:
            errors.append({
                "field": "reg_expiry_date_raw",
                "error": f"تاريخ انتهاء التسجيل ({exp_date_iso}) أقدم من تاريخ التسجيل ({reg_date_iso})",
            })

        # 4) فحص مطابقة قوائم الترميز والكيانات المرجعية
        valid_form_targets = set(ref_ctx.valid_dosage_forms.values())
        if dosage_form_code and valid_form_targets and dosage_form_code not in valid_form_targets:
            errors.append({
                "field": "dosage_form_code",
                "error": f"كود الشكل الصيدلاني '{dosage_raw}' غير معرّف في ref_dosage_forms أو etl_code_mappings",
            })

        valid_route_targets = set(ref_ctx.valid_routes.values())
        if route_code and valid_route_targets and route_code not in valid_route_targets:
            errors.append({
                "field": "route_code",
                "error": f"كود طريقة الإعطاء '{route_raw}' غير معرّف في ref_routes_of_admin أو etl_code_mappings",
            })

        if reg_status_mapped not in VALID_REG_STATUSES:
            errors.append({
                "field": "reg_status_raw",
                "error": f"حالة التسجيل '{status_in}' غير معتمدة (القيم المسموحة: {', '.join(sorted(VALID_REG_STATUSES))})",
            })

        if rx_in not in VALID_RX_TYPES:
            errors.append({
                "field": "prescription_type_raw",
                "error": f"تصنيف الصرف '{rx_in}' غير معتمد (القيم المسموحة: {', '.join(sorted(VALID_RX_TYPES))})",
            })

        if siamed_mfg_id and siamed_mfg_id not in ref_ctx.known_mfg_ids:
            errors.append({
                "field": "siamed_mfg_id",
                "error": f"الشركة المصنعة '{siamed_mfg_id}' غير موجودة في mdm.manufacturers (استورد المصنّعين أولاً)",
            })

        if siamed_agent_id and siamed_agent_id not in ref_ctx.known_agent_ids:
            errors.append({
                "field": "siamed_agent_id",
                "error": f"الوكيل المستورد '{siamed_agent_id}' غير موجود في mdm.importers (استورد الوكلاء أولاً)",
            })

        if errors:
            v_status = "ERROR"
            action = "ERROR"
            stats["error"] += 1
        else:
            v_status = "VALID"
            if siamed_reg_no in ref_ctx.existing_reg_nos:
                action = "UPDATE"
                stats["planned_update"] += 1
            else:
                action = "INSERT"
                stats["planned_insert"] += 1
            stats["valid"] += 1

        staged_rows.append({
            "row_num": idx,
            "siamed_reg_no": siamed_reg_no,
            "siamed_prod_id": siamed_prod_id or None,
            "trade_name": trade_name,
            "generic_name_inn": generic_name_inn,
            "dosage_form_code": dosage_form_code,
            "strength_display": strength_display,
            "pack_size": pack_size,
            "route_code": route_code or None,
            "atc_code": atc_code or None,
            "siamed_mfg_id": siamed_mfg_id,
            "mah_name": mah_name or None,
            "siamed_agent_id": siamed_agent_id,
            "reg_date_raw": reg_date_iso or reg_date_in,
            "reg_expiry_date_raw": exp_date_iso or exp_date_in,
            "reg_status_raw": reg_status_mapped or status_in,
            "storage_conditions": storage_conditions or None,
            "is_cold_chain_raw": is_cold_chain,
            "prescription_type_raw": rx_in,
            "validation_status": v_status,
            "action_planned": action,
            "validation_errors": errors,
        })

    return staged_rows, stats


# ==============================================================================
# 4. طبقة الاتصال بقاعدة بيانات PostgreSQL / Supabase
# ==============================================================================
def get_db_connection(dsn: str):
    if PSYCOPG_DRIVER == "psycopg3":
        return psycopg.connect(dsn)
    if PSYCOPG_DRIVER == "psycopg2":
        return psycopg2.connect(dsn)
    raise RuntimeError(
        "لم يتم العثور على مشغل PostgreSQL. يُرجى التثبيت عبر الأمر:\n"
        '    pip install "psycopg[binary]" dbfread'
    )


def wrap_jsonb(obj: Any) -> Any:
    if PSYCOPG_DRIVER == "psycopg3":
        return Jsonb(obj)
    if PSYCOPG_DRIVER == "psycopg2":
        return psycopg2.extras.Json(obj)
    return json.dumps(obj, ensure_ascii=False)


def fetch_reference_context(conn) -> ReferenceContext:
    code_mappings: Dict[Tuple[str, str], str] = {}
    valid_dosage_forms: Dict[str, str] = {}
    valid_routes: Dict[str, str] = {}
    known_mfg_ids = set()
    known_agent_ids = set()
    existing_reg_nos = set()

    with conn.cursor() as cur:
        cur.execute("SELECT domain, source_value, target_value FROM integration.code_mappings WHERE source_code = 'SIAMED' AND is_active")
        for dom, raw_val, target in cur.fetchall():
            code_mappings[(dom.upper(), raw_val.strip().upper())] = target.strip().upper()

        cur.execute("SELECT form_code, siamed_code FROM ref.dosage_forms")
        for fc, sfc in cur.fetchall():
            valid_dosage_forms[fc.upper()] = fc.upper()
            if sfc:
                valid_dosage_forms[sfc.strip().upper()] = fc.upper()

        cur.execute("SELECT route_code, siamed_code FROM ref.routes")
        for rc, src in cur.fetchall():
            valid_routes[rc.upper()] = rc.upper()
            if src:
                valid_routes[src.strip().upper()] = rc.upper()

        cur.execute("SELECT siamed_mfg_id FROM mdm.manufacturers WHERE siamed_mfg_id IS NOT NULL")
        known_mfg_ids = {r[0].strip() for r in cur.fetchall() if r[0]}

        cur.execute("SELECT siamed_agent_id FROM mdm.importers WHERE siamed_agent_id IS NOT NULL")
        known_agent_ids = {r[0].strip() for r in cur.fetchall() if r[0]}

        cur.execute("SELECT siamed_reg_no FROM mdm.product_registrations")
        existing_reg_nos = {r[0].strip() for r in cur.fetchall() if r[0]}

    return ReferenceContext(
        code_mappings=code_mappings,
        valid_dosage_forms=valid_dosage_forms,
        valid_routes=valid_routes,
        known_mfg_ids=known_mfg_ids,
        known_agent_ids=known_agent_ids,
        existing_reg_nos=existing_reg_nos,
    )


def load_batch_to_staging(
    dsn: str,
    filepath: Path,
    staged_rows: List[Dict[str, Any]],
    stats: Dict[str, int],
    encoding: str,
    uploaded_by: str,
    commit_master: bool = False,
) -> Tuple[str, str, Optional[Tuple[int, int]]]:
    """
    إنشاء سجل الدفعة في etl_import_batches وضخ الصفوف في stg_siamed_products،
    مع خيار استدعاء دالة fn_commit_siamed_products_batch عند طلب --commit.
    """
    file_hash = compute_sha256(filepath)
    now_tag = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    batch_ref = f"IMP-SIAMED-{now_tag}-{file_hash[:6].upper()}"
    batch_status = "VALIDATED" if stats["error"] == 0 else "STAGED"
    source_enc_label = "WINDOWS-1256" if "1256" in encoding.lower() else encoding.upper()

    conn = get_db_connection(dsn)
    commit_result = None
    try:
        with conn.cursor() as cur:
            # 1) إنشاء سجل دفعة الاستيراد
            cur.execute(
                """
                INSERT INTO integration.import_batches (
                    batch_ref, source_code, entity_type, source_file_name,
                    source_sha256, source_encoding, total_rows, valid_rows,
                    error_rows, status, summary
                ) VALUES (
                    %s, 'SIAMED', 'PRODUCTS', %s, %s, %s, %s, %s, %s, %s, %s
                )
                RETURNING id::TEXT
                """,
                (
                    batch_ref,
                    filepath.name,
                    file_hash,
                    source_enc_label,
                    stats["total"],
                    stats["valid"],
                    stats["error"],
                    batch_status,
                    wrap_jsonb({
                        "uploadedByName": uploaded_by,
                        "planned_insert": stats["planned_insert"],
                        "planned_update": stats["planned_update"],
                        "reader_engine": "dbfread" if HAS_DBFREAD else "pure_python_dbf",
                    }),
                ),
            )
            batch_id = cur.fetchone()[0]

            # 2) إدخال الصفوف في stg_siamed_products
            insert_sql = """
                INSERT INTO integration.staging_records (
                    batch_id, row_number, entity_type, source_record_id, source_key,
                    raw_payload, normalized_payload, validation_status,
                    planned_action, validation_errors, processed_at
                ) VALUES (
                    %s, %s, 'PRODUCTS', %s, %s, %s::jsonb, %s::jsonb, %s, %s, %s::jsonb, NOW()
                )
            """
            canonical_keys = [
                "siamed_reg_no", "siamed_prod_id", "trade_name", "generic_name_inn",
                "dosage_form_code", "strength_display", "pack_size", "route_code",
                "atc_code", "siamed_mfg_id", "mah_name", "siamed_agent_id",
                "reg_date_raw", "reg_expiry_date_raw", "reg_status_raw",
                "storage_conditions", "is_cold_chain_raw", "prescription_type_raw",
            ]
            params = [
                (
                    batch_id,
                    r["row_num"],
                    r["siamed_prod_id"],
                    r["siamed_reg_no"],
                    wrap_jsonb({k: r.get(k) for k in canonical_keys}),
                    wrap_jsonb({k: r.get(k) for k in canonical_keys}),
                    r["validation_status"],
                    r["action_planned"],
                    wrap_jsonb(r["validation_errors"]),
                )
                for r in staged_rows
            ]
            cur.executemany(insert_sql, params)

            # 3) Adapted: this ETL stages only. Committing master data happens
            # through the backend API (review + approve + commit) so that
            # authorization, SoD and audit stay in the application layer.
            if commit_master:
                print(
                    "[i] --commit requested but disabled in the adapted ETL: "
                    f"batch {batch_ref} is staged only; commit via backend API "
                    f"POST /integration/siamed/batches/{batch_id}/commit"
                )

        conn.commit()
        return batch_id, batch_ref, commit_result
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# ==============================================================================
# 5. تصدير تقارير CSV ومعاينة هيكل DBF (CLI Commands)
# ==============================================================================
def write_error_report_csv(staged_rows: List[Dict[str, Any]], out_path: Path) -> int:
    error_rows = [r for r in staged_rows if r["validation_status"] == "ERROR"]
    if not error_rows:
        return 0
    with open(out_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["رقم الصف", "رقم التسجيل", "الاسم التجاري", "كود المصنّع", "كود الوكيل", "تفاصيل الأخطاء"])
        for r in error_rows:
            errs = " | ".join(f"[{e['field']}] {e['error']}" for e in r["validation_errors"])
            writer.writerow([
                r["row_num"],
                r["siamed_reg_no"],
                r["trade_name"],
                r["siamed_mfg_id"],
                r["siamed_agent_id"],
                errs,
            ])
    return len(error_rows)


def cmd_inspect(filepath: Path, encoding: str, sample_size: int = 5) -> None:
    meta, rows = read_source_records(filepath, encoding=encoding)
    print("=" * 72)
    print(f"فحص ملف سياميد: {filepath.name}")
    print(f"المحرك المستخدم: {'dbfread' if HAS_DBFREAD else 'Pure-Python FoxPro Reader'} | الترميز: {encoding}")
    print(f"عدد الأعمدة: {len(meta)} | عدد السجلات النشطة (بعد استبعاد المحذوف): {len(rows)}")
    print("=" * 72)
    print(f"{'اسم العمود (FoxPro)':<22} | {'النوع':<6} | {'الطول':<6}")
    print("-" * 42)
    for fld in meta:
        print(f"{fld.name:<22} | {fld.field_type:<6} | {fld.length:<6}")

    print("\n--- عينة من البيانات بعد التحويل إلى UTF-8 ---")
    for i, r in enumerate(rows[:sample_size], 1):
        print(f"\n[سجل #{i}]")
        for k, v in r.items():
            if v:
                print(f"  {k}: {v}")


def cmd_export_csv(filepath: Path, out_path: Path, encoding: str) -> None:
    meta, rows = read_source_records(filepath, encoding=encoding)
    fieldnames = [m.name for m in meta]
    with open(out_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    print(f"[✓] تم تحويل {len(rows)} سجل بنجاح من ({encoding}) إلى UTF-8-BOM في الملف: {out_path}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="أداة استيراد ومعالجة ملفات FoxPro (.DBF) الصادرة من نظام سياميد (SIAMED) إلى PostgreSQL/Supabase"
    )
    parser.add_argument("--inspect", type=Path, help="فحص هيكل ملف .DBF وعرض أسماء الأعمدة وعينة عربية بالترميز الصحيح")
    parser.add_argument("--export-csv", type=Path, help="تحويل ملف .DBF مباشرة إلى ملف .CSV بترميز UTF-8-BOM لفتحه في Excel")
    parser.add_argument("--out", type=Path, help="مسار ملف الإخراج (يُستخدم مع --export-csv أو لتقرير الأخطاء)")
    parser.add_argument("--input", type=Path, help="مسار ملف .DBF (أو .CSV) المراد فحصه وضخه في stg_siamed_products")
    parser.add_argument("--dsn", type=str, default=os.getenv("DATABASE_URL", ""), help="رابط الاتصال بقاعدة بيانات PostgreSQL (أو المتغير DATABASE_URL)")
    parser.add_argument("--user", type=str, default="SIAMED_ETL_BOT", help="اسم المستخدم/القسم رافع الدفعة للتدقيق")
    parser.add_argument("--map", type=Path, dest="map_path", help="مسار ملف مطابقة الأعمدة siamed_column_map.json")
    parser.add_argument("--encoding", type=str, default="cp1256", help="ترميز الملف المصدر (الافتراضي: cp1256 لملفات FoxPro العربية)")
    parser.add_argument("--commit", action="store_true", help="اعتماد الدفعة نهائياً في mdm.product_registrations عبر fn_commit_siamed_products_batch إذا كانت الأخطاء = 0")

    args = parser.parse_args()

    if args.inspect:
        cmd_inspect(args.inspect, encoding=args.encoding)
        return 0

    if args.export_csv:
        out_csv = args.out or args.export_csv.with_suffix(".utf8.csv")
        cmd_export_csv(args.export_csv, out_csv, encoding=args.encoding)
        return 0

    if not args.input:
        parser.print_help()
        return 1

    if not args.dsn:
        print("[خطأ] يجب تمرير رابط قاعدة البيانات عبر --dsn أو ضبط متغير البيئة DATABASE_URL.", file=sys.stderr)
        return 2

    cfg = load_mapping_config(args.map_path)
    encoding = args.encoding or cfg.get("default_encoding", "cp1256")

    print(f"[1/4] جاري قراءة الملف ({args.input.name}) بترميز {encoding} وتحويله إلى UTF-8...")
    _, raw_rows = read_source_records(args.input, encoding=encoding)
    print(f"      تمت قراءة {len(raw_rows)} سجل نشط.")

    print("[2/4] جاري تحميل قوائم الترميز والمصنّعين والوكلاء من قاعدة البيانات...")
    conn = get_db_connection(args.dsn)
    try:
        ref_ctx = fetch_reference_context(conn)
    finally:
        conn.close()

    print("[3/4] جاري تنفيذ الفحص المسبق (Dry-Run Validation)...")
    staged_rows, stats = map_and_validate_rows(raw_rows, cfg, ref_ctx)

    print("[4/4] جاري ضخ الدفعة في etl_import_batches و stg_siamed_products...")
    batch_id, batch_ref, commit_res = load_batch_to_staging(
        dsn=args.dsn,
        filepath=args.input,
        staged_rows=staged_rows,
        stats=stats,
        encoding=encoding,
        uploaded_by=args.user,
        commit_master=args.commit,
    )

    print("\n" + "=" * 72)
    print(f"ملخص دفعة الاستيراد: {batch_ref}")
    print(f"معرّف الدفعة (UUID): {batch_id}")
    print("-" * 72)
    print(f"  إجمالي السجلات المقروءة : {stats['total']}")
    print(f"  السجلات السليمة (VALID) : {stats['valid']}  (جديد INSERT: {stats['planned_insert']} | تحديث UPDATE: {stats['planned_update']})")
    print(f"  السجلات المرفوضة (ERROR): {stats['error']}")
    if stats["error"] == 0:
        print("  [i] Batch staged cleanly. Validate, review, approve and commit via backend API:")
        print(f"      POST /integration/siamed/batches/{batch_id}/validate -> /approve -> /commit")
    else:
        err_csv = args.out or args.input.with_name(f"{args.input.stem}_errors.csv")
        cnt = write_error_report_csv(staged_rows, err_csv)
        print(f"  [!] تم تصدير تقرير الأخطاء ({cnt} صف) لمراجعة قسم التسجيل في: {err_csv}")
    print("=" * 72)
    return 0 if stats["error"] == 0 else 3


if __name__ == "__main__":
    raise SystemExit(main())

