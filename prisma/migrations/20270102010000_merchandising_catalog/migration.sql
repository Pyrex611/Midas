-- MIDAS-NEWS-001 phase 0: catalog sources/items and media assets

CREATE TABLE IF NOT EXISTS "catalog_sources" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "project_id" TEXT,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'json_url',
  "url" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "field_mapping_json" JSONB,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "last_synced_at" TIMESTAMP(3),
  "last_sync_error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "catalog_sources_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "catalog_sources_workspace_id_idx" ON "catalog_sources"("workspace_id");

CREATE TABLE IF NOT EXISTS "catalog_items" (
  "id" TEXT NOT NULL,
  "source_id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "external_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "category" TEXT,
  "price" DOUBLE PRECISION,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "image_url" TEXT,
  "deep_link" TEXT,
  "is_available" BOOLEAN NOT NULL DEFAULT true,
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "metadata_json" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "catalog_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "catalog_items_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "catalog_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "catalog_items_source_id_external_id_key" ON "catalog_items"("source_id", "external_id");
CREATE INDEX IF NOT EXISTS "catalog_items_workspace_id_category_idx" ON "catalog_items"("workspace_id", "category");

CREATE TABLE IF NOT EXISTS "media_assets" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "project_id" TEXT,
  "url" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'IMAGE',
  "alt_text" TEXT,
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "provenance" TEXT NOT NULL DEFAULT 'catalog_photo',
  "metadata_json" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "media_assets_workspace_id_idx" ON "media_assets"("workspace_id");
