"""Minimal client for the data.gov.in Open Government Data (OGD) API.

GET https://api.data.gov.in/resource/{resource_id}?api-key=KEY&format=json&offset=0&limit=N
returns {"title", "desc", "org", "sector", "field": [{id, name, type}], "records": [...], "total", ...}.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field

import requests

BASE_URL = "https://api.data.gov.in/resource/"


@dataclass
class Dataset:
    resource_id: str
    title: str
    description: str
    org: list[str]
    fields: dict[str, str]                      # field id -> human-readable name
    records: list[dict] = field(default_factory=list)
    total: int = 0


def api_key() -> str:
    key = os.environ.get("DATA_GOV_IN_API_KEY")
    if not key:
        raise RuntimeError("Set DATA_GOV_IN_API_KEY (get a free key at https://data.gov.in -> My Account -> API key).")
    return key


def _get(resource_id: str, offset: int, limit: int, filters: dict | None, session: requests.Session) -> dict:
    params = {"api-key": api_key(), "format": "json", "offset": offset, "limit": limit}
    for k, v in (filters or {}).items():
        params[f"filters[{k}]"] = v
    r = session.get(BASE_URL + resource_id, params=params, timeout=60)
    r.raise_for_status()
    data = r.json()
    if data.get("status") == "error":
        raise RuntimeError(f"data.gov.in error for {resource_id}: {data.get('message')}")
    return data


def fetch_dataset(resource_id: str, max_records: int = 1000, page_size: int = 500,
                  filters: dict | None = None, session: requests.Session | None = None) -> Dataset:
    """Fetch up to ``max_records`` records of one resource, following pagination."""
    session = session or requests.Session()
    first = _get(resource_id, 0, min(page_size, max_records), filters, session)
    ds = Dataset(
        resource_id=resource_id,
        title=first.get("title") or resource_id,
        description=first.get("desc") or "",
        org=first.get("org") or [],
        fields={f["id"]: f.get("name") or f["id"] for f in first.get("field", [])},
        records=list(first.get("records", [])),
        total=int(first.get("total") or 0),
    )
    while len(ds.records) < min(max_records, ds.total):
        page = _get(resource_id, len(ds.records), min(page_size, max_records - len(ds.records)), filters, session)
        rows = page.get("records", [])
        if not rows:
            break
        ds.records.extend(rows)
    return ds


def record_to_text(ds: Dataset, record: dict) -> str:
    """One record -> one self-describing passage, so retrieval works without the schema."""
    parts = [f"{ds.fields.get(k, k)}: {v}" for k, v in record.items() if v not in (None, "", "NA")]
    return f"[{ds.title}] " + "; ".join(parts)
