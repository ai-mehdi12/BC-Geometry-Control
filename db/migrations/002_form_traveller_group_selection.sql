-- Store per-BCM selectedNextId for form traveller UI (round-trip with JSON).

ALTER TABLE project_ui_selection
  ADD COLUMN IF NOT EXISTS form_traveller_group_meta JSONB NOT NULL DEFAULT '{}'::jsonb;