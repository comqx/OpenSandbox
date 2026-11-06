# Copyright 2026 The OpenSandbox Authors
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Console-owned snapshot remark and image address.

The lifecycle snapshot image is filled only after the commit succeeds. The
console records the remark and the default image address at create time so
the snapshot list can show them immediately.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi.responses import Response

from app.config import get_settings
from app.history.store import history_connection, history_pool_available

logger = logging.getLogger(__name__)

_MAX_DESCRIPTION = 2000


class SnapshotRecordError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "INVALID_SNAPSHOT") -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def description_from_body(body: dict[str, Any] | None) -> str:
    if not body or "description" not in body or body.get("description") is None:
        return ""
    raw = body.get("description")
    if not isinstance(raw, str):
        raise SnapshotRecordError("备注必须是文本")
    text = raw.strip()
    if len(text) > _MAX_DESCRIPTION:
        raise SnapshotRecordError("备注不能超过 2000 个字符")
    return text


def snapshot_image_uri(registry: str, namespace: str, sandbox_id: str) -> str:
    """Default snapshot image: ``<registry>:<namespace>-<sandbox id>``."""
    prefix = registry.strip().rstrip("/")
    ns = namespace.strip()
    sandbox = sandbox_id.strip()
    if not prefix or not ns or not sandbox:
        return ""
    return f"{prefix}:{ns}-{sandbox}"


def save_snapshot_record(
    *,
    snapshot_id: str,
    tenant_name: str,
    namespace: str,
    sandbox_id: str,
    description: str,
    image_uri: str,
) -> bool:
    if not snapshot_id or not history_pool_available():
        if snapshot_id and not history_pool_available():
            logger.warning("snapshot record %s was not stored: history database is disabled", snapshot_id)
        return False
    with history_connection() as conn:
        conn.execute(
            """
            INSERT INTO console_sandbox_snapshots (
                snapshot_id, tenant_name, namespace, sandbox_id, description, image_uri
            ) VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (snapshot_id) DO UPDATE SET
                tenant_name = EXCLUDED.tenant_name,
                namespace = EXCLUDED.namespace,
                sandbox_id = EXCLUDED.sandbox_id,
                description = EXCLUDED.description,
                image_uri = EXCLUDED.image_uri
            """,
            (snapshot_id, tenant_name, namespace, sandbox_id, description, image_uri),
        )
    return True


def load_snapshot_records(snapshot_ids: list[str]) -> dict[str, dict[str, Any]]:
    ids = [item for item in snapshot_ids if item]
    if not ids or not history_pool_available():
        return {}
    with history_connection() as conn:
        rows = conn.execute(
            """
            SELECT snapshot_id, tenant_name, namespace, sandbox_id, description, image_uri
            FROM console_sandbox_snapshots
            WHERE snapshot_id = ANY(%s)
            """,
            (ids,),
        ).fetchall()
    return {str(row["snapshot_id"]): dict(row) for row in rows}


def forget_snapshot_if_deleted(snapshot_id: str, result: Any) -> None:
    """Drop the console row after the lifecycle delete is accepted."""
    if isinstance(result, Response):
        if result.status_code < 400:
            delete_snapshot_record(snapshot_id)
        return
    delete_snapshot_record(snapshot_id)


def delete_snapshot_record(snapshot_id: str) -> None:
    if not snapshot_id or not history_pool_available():
        return
    with history_connection() as conn:
        conn.execute(
            "DELETE FROM console_sandbox_snapshots WHERE snapshot_id = %s",
            (snapshot_id,),
        )


def apply_snapshot_view(
    item: dict[str, Any],
    *,
    stored: dict[str, Any] | None,
    registry: str,
    namespace: str,
) -> dict[str, Any]:
    row = stored or {}
    description = str(row.get("description") or "").strip()
    if description:
        item["description"] = description
    sandbox_id = str(row.get("sandbox_id") or item.get("sandboxId") or item.get("sourceSandboxId") or "").strip()
    ns = str(row.get("namespace") or namespace or "").strip()
    image = str(row.get("image_uri") or "").strip() or snapshot_image_uri(registry, ns, sandbox_id)
    if image:
        item["image"] = image
    if sandbox_id and not item.get("sandboxId"):
        item["sandboxId"] = sandbox_id
    return item


def remember_created_snapshot(
    snapshot: Any,
    *,
    tenant_name: str,
    namespace: str,
    sandbox_id: str,
    description: str,
) -> Any:
    if not isinstance(snapshot, dict):
        return snapshot
    snapshot_id = str(snapshot.get("id") or "").strip()
    registry = get_settings().bff_snapshot_image_registry
    image_uri = snapshot_image_uri(registry, namespace, sandbox_id)
    if snapshot_id:
        try:
            save_snapshot_record(
                snapshot_id=snapshot_id,
                tenant_name=tenant_name,
                namespace=namespace,
                sandbox_id=sandbox_id,
                description=description,
                image_uri=image_uri,
            )
        except Exception:
            logger.exception("Failed to store snapshot record %s", snapshot_id)
    return apply_snapshot_view(
        snapshot,
        stored={
            "description": description,
            "namespace": namespace,
            "sandbox_id": sandbox_id,
            "image_uri": image_uri,
        },
        registry=registry,
        namespace=namespace,
    )


def enrich_snapshot_response(
    data: Any,
    *,
    namespace: str = "",
    namespaces_by_tenant: dict[str, str] | None = None,
) -> Any:
    if not isinstance(data, dict):
        return data
    registry = get_settings().bff_snapshot_image_registry
    if isinstance(data.get("items"), list):
        items = [item for item in data["items"] if isinstance(item, dict)]
        stored = load_snapshot_records([str(item.get("id") or "") for item in items])
        for item in items:
            tenant = str(item.get("tenant") or "")
            item_namespace = namespace
            if namespaces_by_tenant and tenant:
                item_namespace = namespaces_by_tenant.get(tenant, item_namespace)
            apply_snapshot_view(
                item,
                stored=stored.get(str(item.get("id") or "")),
                registry=registry,
                namespace=item_namespace,
            )
        return data
    if data.get("id"):
        snapshot_id = str(data["id"])
        stored = load_snapshot_records([snapshot_id])
        apply_snapshot_view(
            data,
            stored=stored.get(snapshot_id),
            registry=registry,
            namespace=namespace,
        )
    return data


def catalog_image_for_ready_snapshot(snapshot: dict[str, Any], *, actor: str, maintainer: str) -> dict[str, Any]:
    """Bind a Ready snapshot image to a catalog row that stays off the shared image list."""
    from app.image_catalog import ImageCatalogError, ensure_unlisted_image

    status = snapshot.get("status") if isinstance(snapshot.get("status"), dict) else {}
    if str(status.get("state") or "") != "Ready":
        raise SnapshotRecordError("快照完成后才能预热", 409, "SNAPSHOT_NOT_READY")
    image = str(snapshot.get("image") or "").strip()
    if not image:
        raise SnapshotRecordError("这张快照还没有镜像地址", 400, "SNAPSHOT_IMAGE_MISSING")
    tag = image.rsplit(":", 1)[-1] if ":" in image else image
    try:
        return ensure_unlisted_image(image, (tag or "快照镜像")[:80], maintainer, actor)
    except ImageCatalogError as exc:
        raise SnapshotRecordError(exc.message, exc.status_code, exc.code) from exc
