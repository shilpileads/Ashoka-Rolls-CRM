// One idempotent SQL script. Plain PostgreSQL so it runs on PGlite and hosted databases unchanged.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS app_schema_migrations (
  version int PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_users (
  id serial PRIMARY KEY,
  name text NOT NULL,
  email text,
  role text NOT NULL DEFAULT 'sales',      -- admin | sales | viewer
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS units (
  id serial PRIMARY KEY,
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  address text NOT NULL,
  gst_no text NOT NULL,
  email text,
  phone text
);

CREATE TABLE IF NOT EXISTS clients (
  id serial PRIMARY KEY,
  client_code text UNIQUE,
  name text NOT NULL UNIQUE,
  address text, city text, state text,
  industry text,
  customer_type text,       -- Existing Customer | New Prospect ...
  market_type text,         -- Domestic | Export
  serviced_from text,
  segment text,
  gst_no text,
  drive_folder_url text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS generated_pdf_files (
  id bigserial PRIMARY KEY,
  entity_type text NOT NULL CHECK (entity_type IN ('quote', 'pi', 'invoice')),
  entity_id bigint NOT NULL,
  client_id int NOT NULL REFERENCES clients(id),
  sha256 text NOT NULL,
  drive_file_id text NOT NULL,
  web_view_link text NOT NULL,
  filename text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, sha256)
);
CREATE INDEX IF NOT EXISTS generated_pdf_files_latest_idx
  ON generated_pdf_files(entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS contacts (
  id serial PRIMARY KEY,
  client_id int NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name text, designation text, email text, phone text, salutation text,
  is_primary boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS enquiries (
  id serial PRIMARY KEY,
  enquiry_no text UNIQUE NOT NULL,
  client_id int NOT NULL REFERENCES clients(id),
  contact_id int REFERENCES contacts(id),
  enquiry_date date NOT NULL DEFAULT current_date,
  received_at timestamptz NOT NULL DEFAULT now(),
  source text,
  email_link text,
  enquiry_type text NOT NULL DEFAULT 'jobwork',     -- jobwork | new_roll
  jobwork_types text,                               -- Recoating, Grinding, Repair (comma separated)
  subject text,
  stage text NOT NULL DEFAULT 'enquiry',            -- enquiry | quoted | revised | po | pi | invoiced | paid | lost
  sales_manager_id int REFERENCES app_users(id),
  status text NOT NULL DEFAULT 'open',              -- open | won | lost | hold
  lost_reason text,
  next_followup date,
  missing_details text,
  details_asked text,
  remarks text,
  legacy_ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS enquiries_client_idx ON enquiries(client_id);
CREATE INDEX IF NOT EXISTS enquiries_stage_idx ON enquiries(stage);

CREATE TABLE IF NOT EXISTS enquiry_rolls (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  line_no int NOT NULL DEFAULT 1,
  section text, roll_type text, coating text, machine text, position text,
  qty int NOT NULL DEFAULT 1,
  drawing_no text, drawing_link text,
  dia double precision, fl double precision,
  camber text, other_spec text,
  coating_thickness text, hardness text, drilling text, repair_work text,
  shell_od double precision, shell_thk double precision, bearing_no text, bearing_centre double precision,
  shaft_od double precision, shaft_len double precision,
  shell_material text, journal_type text, shaft_material text, dyn_balancing text
);

CREATE TABLE IF NOT EXISTS rate_card (
  id serial PRIMARY KEY,
  job_type text NOT NULL,
  work_type text NOT NULL,
  section text, roll_type text, coating text,
  thickness text, hardness text,
  min_rate text, std_rate text,
  rate_unit text DEFAULT 'Rs / sq cm',
  dia_from double precision, dia_to double precision,
  notes text
);

CREATE TABLE IF NOT EXISTS steel_rates (
  id serial PRIMARY KEY,
  kind text NOT NULL,              -- pipe | shaft | casting
  label text NOT NULL,
  rs_per_kg double precision NOT NULL,
  UNIQUE(kind, label)
);

CREATE TABLE IF NOT EXISTS quotes (
  id serial PRIMARY KEY,
  quote_no text NOT NULL,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  revision int NOT NULL DEFAULT 0,
  quote_date date NOT NULL DEFAULT current_date,
  unit_id int REFERENCES units(id),
  attn text, salutation text,
  status text NOT NULL DEFAULT 'draft',        -- draft | sent | accepted | rejected | superseded
  subtotal double precision NOT NULL DEFAULT 0,
  gst_pct double precision NOT NULL DEFAULT 18,
  validity text, delivery text, rate_terms text, payment_terms text, extra_terms text,
  pdf_url text, email_link text,
  sent_at timestamptz,
  revision_reason text,
  created_by int REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(quote_no, revision)
);

CREATE TABLE IF NOT EXISTS quote_lines (
  id serial PRIMARY KEY,
  quote_id int NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  line_no int NOT NULL,
  roll_id int REFERENCES enquiry_rolls(id),
  description text NOT NULL,
  qty int NOT NULL DEFAULT 1,
  unit_price double precision NOT NULL DEFAULT 0,
  costing jsonb
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  quote_id int REFERENCES quotes(id),
  po_no text, po_date date, order_type text,
  value double precision, rgp_dc_no text, pdf_url text
);
CREATE TABLE IF NOT EXISTS proforma_invoices (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  pi_no text, pi_date date, amount double precision, advance_received double precision, pdf_url text
);
CREATE TABLE IF NOT EXISTS invoices (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  invoice_no text, invoice_date date, amount double precision, pdf_url text
);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS settled boolean;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS open_amount double precision;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_guid text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_source text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_copy_url text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS mail_msg_id text;
CREATE TABLE IF NOT EXISTS payments (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  invoice_id int REFERENCES invoices(id),
  paid_on date, amount double precision, mode text, reference text
);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tally_guid text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tally_source text;

CREATE TABLE IF NOT EXISTS documents (
  id serial PRIMARY KEY,
  enquiry_id int REFERENCES enquiries(id) ON DELETE CASCADE,
  client_id int REFERENCES clients(id),
  kind text NOT NULL,              -- enquiry | drawing | quote | po | pi | invoice | other
  name text,
  url text NOT NULL,
  gmail_msg_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS emails (
  gmail_msg_id text PRIMARY KEY,
  mailbox text,
  thread_id text,
  from_addr text, to_addr text, subject text,
  sent_at timestamptz,
  snippet text,
  classification text,             -- enquiry | quotation | po | pi | invoice | payment | followup | other
  enquiry_id int REFERENCES enquiries(id) ON DELETE SET NULL,
  needs_review boolean NOT NULL DEFAULT true,
  source_row int
);

CREATE TABLE IF NOT EXISTS activity (
  id serial PRIMARY KEY,
  enquiry_id int REFERENCES enquiries(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  by_user int REFERENCES app_users(id),
  action text NOT NULL,
  detail text
);

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value text NOT NULL
);

-- historic rows can be undated (never invent a date)
ALTER TABLE enquiries ALTER COLUMN enquiry_date DROP NOT NULL;

-- speed: Postgres does not index foreign keys by itself
CREATE INDEX IF NOT EXISTS quotes_enq_idx ON quotes(enquiry_id);
CREATE INDEX IF NOT EXISTS quotes_no_idx ON quotes(quote_no);
CREATE INDEX IF NOT EXISTS quotes_date_idx ON quotes(quote_date);
CREATE INDEX IF NOT EXISTS quote_lines_quote_idx ON quote_lines(quote_id);
CREATE INDEX IF NOT EXISTS po_enq_idx ON purchase_orders(enquiry_id);
CREATE INDEX IF NOT EXISTS pi_enq_idx ON proforma_invoices(enquiry_id);
CREATE INDEX IF NOT EXISTS inv_enq_idx ON invoices(enquiry_id);
CREATE INDEX IF NOT EXISTS inv_date_idx ON invoices(invoice_date);
CREATE INDEX IF NOT EXISTS pay_enq_idx ON payments(enquiry_id);
CREATE INDEX IF NOT EXISTS docs_enq_idx ON documents(enquiry_id);
CREATE INDEX IF NOT EXISTS docs_client_idx ON documents(client_id);
CREATE INDEX IF NOT EXISTS contacts_client_idx ON contacts(client_id);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS email2 text;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS phone2 text;
CREATE INDEX IF NOT EXISTS rolls_enq_idx ON enquiry_rolls(enquiry_id);
CREATE INDEX IF NOT EXISTS activity_enq_idx ON activity(enquiry_id);
CREATE INDEX IF NOT EXISTS enquiries_date_idx ON enquiries(enquiry_date);
CREATE INDEX IF NOT EXISTS enquiries_status_idx ON enquiries(status);
CREATE INDEX IF NOT EXISTS enquiries_mgr_idx ON enquiries(sales_manager_id);

-- Tally: which companies are in the accounting master
ALTER TABLE clients ADD COLUMN IF NOT EXISTS in_tally boolean NOT NULL DEFAULT false;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS not_a_company boolean NOT NULL DEFAULT false;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS manual_hidden boolean NOT NULL DEFAULT false;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS name_ok boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS clients_tally_idx ON clients(in_tally);
-- live mail: an enquiry-looking mail waits here ('new') until someone creates the enquiry ('created') or dismisses it
ALTER TABLE emails ADD COLUMN IF NOT EXISTS inbox_status text;
-- the AI/rule reading of a waiting mail: ai_verdict 'enquiry' | 'not', ai_why = a few plain words shown next to the mail
ALTER TABLE emails ADD COLUMN IF NOT EXISTS ai_verdict text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS ai_why text;
-- plain enquiry reference: JW-26-27/0042 (job work) or NR-26-27/0007 (new roll). The old row/number stays in enquiry_no.
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS ref text;
-- the master sheet holds one block of rows twice; the second copy is flagged here and left out of every count
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS duplicate_of int REFERENCES enquiries(id) ON DELETE SET NULL;
-- leads: active | dormant (old, parked for later outreach) | lost. NULL = decided from last activity.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS lead_bucket text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS tally_name text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS tally_units text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS tally_match text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS ai_verdict text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS ai_reason text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS industry_src text;
CREATE TABLE IF NOT EXISTS client_aliases (
  id serial PRIMARY KEY,
  client_id int NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  alias text NOT NULL,
  UNIQUE (client_id, alias)
);
CREATE TABLE IF NOT EXISTS client_industry_ai (
  client_id int PRIMARY KEY,
  result jsonb NOT NULL,
  made_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tally_suggestions (
  id serial PRIMARY KEY,
  tally_client_id int NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  candidate_client_id int NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  score real,
  status text NOT NULL DEFAULT 'pending',
  UNIQUE (tally_client_id, candidate_client_id)
);

-- client balances taken from Credflow ledger statements (latest per client = what is outstanding)
CREATE TABLE IF NOT EXISTS receivables (
  id serial PRIMARY KEY,
  client_id int NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  as_of date NOT NULL,
  balance_due double precision NOT NULL,
  source_email text,
  UNIQUE (client_id, as_of)
);

-- full email store (historical mailbox read + live marketing@ sync)
ALTER TABLE emails ADD COLUMN IF NOT EXISTS message_id text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS cc_addr text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS body_text text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS labels text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS direction text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS has_attachments boolean NOT NULL DEFAULT false;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS client_id int REFERENCES clients(id) ON DELETE SET NULL;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS confidence real;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS reasons text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS matched_by text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS refs jsonb;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS source_file text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS thread_hex text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS from_name text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS names jsonb;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS body_html text;
-- the name a company is also known by (shown in the app after the company name, never printed on a document)
ALTER TABLE clients ADD COLUMN IF NOT EXISTS aka text;
-- open enquiries parked by hand (dormant); they leave the Open count and can be reopened
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS dormant boolean NOT NULL DEFAULT false;
-- the client's own number for the request (RFQ / enquiry / indent no.), when they gave one
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS client_ref text;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS no_enquiry_on_file boolean NOT NULL DEFAULT false;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS client_message text;   -- the message the client sent, as pasted when the enquiry was saved
-- quotation made and handed to the sales manager (internal), not yet sent to the client
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS with_mgr boolean NOT NULL DEFAULT false;
-- do not ping for the client's reminders on this enquiry (the reason is kept here), e.g. while the manager finalises the rate
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS reply_hold text;
-- roll form: which fields are not applicable / missing, and the roller + work names clients introduced
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS field_status jsonb;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS our_coating text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS lead_checked boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS roll_options (kind text NOT NULL, name text NOT NULL, PRIMARY KEY (kind, name));
CREATE TABLE IF NOT EXISTS enquiry_contacts (
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  contact_id int NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'cc',
  PRIMARY KEY (enquiry_id, contact_id)
);
CREATE INDEX IF NOT EXISTS emails_thread_idx ON emails(thread_id);
CREATE INDEX IF NOT EXISTS emails_client_idx ON emails(client_id);
CREATE INDEX IF NOT EXISTS emails_enquiry_idx ON emails(enquiry_id);

CREATE TABLE IF NOT EXISTS email_attachments (
  id serial PRIMARY KEY,
  email_key text NOT NULL REFERENCES emails(gmail_msg_id) ON DELETE CASCADE,
  filename text, mime text, size int,
  sha1 text,
  text_content text,
  saved_path text,
  drive_url text,
  kind text
);
CREATE INDEX IF NOT EXISTS email_att_sha_idx ON email_attachments(sha1);
CREATE INDEX IF NOT EXISTS email_att_key_idx ON email_attachments(email_key);
CREATE INDEX IF NOT EXISTS emails_class_idx ON emails(classification);

-- keep every master-sheet column for each imported enquiry
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS legacy_data jsonb;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS legacy_data jsonb;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS hub_od double precision;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS id_mm double precision;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS oal double precision;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS journal_lens text;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS sleeve text;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS phone text;   -- a sales manager's phone, printed on his quotations
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS work_kind text;   -- new_roll | job_work, set per roller line when one enquiry mixes both (else the enquiry's type is used)
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS construction text;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS roll_material text;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS job_kind text;   -- the type of work of this one roller (Recoating, Grinding, Repair or a mix)

-- approval + sending workflow
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS approved_by int REFERENCES app_users(id);
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS approval_note text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sent_to text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sent_message_id text;
-- delivery journey: approved -> given to the sales manager (often on WhatsApp) -> manager sent it to the client -> (optionally) emailed officially
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS handed_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS handed_to int REFERENCES app_users(id);
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS handed_via text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sent_via text;     -- email | manager_whatsapp | manager_other | manual
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS emailed_at timestamptz;

-- deleting an enquiry removes rolls and quotes together; cross references must not block it
ALTER TABLE quote_lines DROP CONSTRAINT IF EXISTS quote_lines_roll_id_fkey;
ALTER TABLE quote_lines ADD CONSTRAINT quote_lines_roll_id_fkey FOREIGN KEY (roll_id) REFERENCES enquiry_rolls(id) ON DELETE SET NULL;
ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_quote_id_fkey;
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE SET NULL;

-- ---- jobwork: rollers that come in on a challan / job card, get worked on, go out on a challan, and are invoiced
CREATE TABLE IF NOT EXISTS jobcards (
  id serial PRIMARY KEY,
  job_no text,                                   -- the job card number printed on the form, e.g. ARL/26-27/2774
  client_id int REFERENCES clients(id),
  party_name text NOT NULL,                      -- as written on the sheet (kept even when no company is matched)
  party_code text,
  unit text,                                     -- Ahmedabad | Kheda | Ghaziabad
  challan_in_no text, challan_in_date date, received_on date,
  po_id int REFERENCES purchase_orders(id) ON DELETE SET NULL,
  enquiry_id int REFERENCES enquiries(id) ON DELETE SET NULL,
  po_ref text,                                   -- the client's PO / work-order number, when known
  remarks text, source text DEFAULT 'app',       -- app | excel
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobcards_client ON jobcards(client_id);
CREATE TABLE IF NOT EXISTS jobcard_rollers (
  id serial PRIMARY KEY,
  jobcard_id int NOT NULL REFERENCES jobcards(id) ON DELETE CASCADE,
  line_no int NOT NULL DEFAULT 1,
  roller_job_no text,                            -- the per-roller job number on the sheet (AM330, 574, 1726 ...)
  roll_name text, job_work text,
  initial_dia double precision, finish_dia double precision, face_len double precision,
  qty_in int NOT NULL DEFAULT 1,
  camber text, hardness text, thickness text, rubber_type text, journal_repair text,
  in_date date, remark text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobcard_rollers_jc ON jobcard_rollers(jobcard_id);
CREATE TABLE IF NOT EXISTS jw_dispatches (         -- one outgoing challan
  id serial PRIMARY KEY,
  challan_out_no text NOT NULL, out_date date,
  client_id int REFERENCES clients(id), party_name text,
  invoice_id int REFERENCES invoices(id) ON DELETE SET NULL,
  invoice_no text,                               -- the Tally invoice number once known
  remarks text, source text DEFAULT 'app',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS jw_dispatch_lines (
  id serial PRIMARY KEY,
  dispatch_id int NOT NULL REFERENCES jw_dispatches(id) ON DELETE CASCADE,
  roller_id int NOT NULL REFERENCES jobcard_rollers(id) ON DELETE CASCADE,
  qty_out int NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS jw_dl_roller ON jw_dispatch_lines(roller_id);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS party_code text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS jw_remark text;                 -- Mohit's note on a party: P CLOSED, DAD ROLL ...
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS bearing_seat text;
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS file_url text;                -- the uploaded challan copy
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS vehicle_no text;
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS transporter text;
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS eway_no text;
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS return_by date;
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS declared_value double precision;
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS extra_json text;              -- other fields printed on the challan or added by hand: [{label, value}]
ALTER TABLE jobcards ADD COLUMN IF NOT EXISTS jw_remark text;               -- Mohit's note against this party code: P CLOSED, DAD ROLL
ALTER TABLE jobcard_rollers ADD COLUMN IF NOT EXISTS processed_on date;
ALTER TABLE jobcard_rollers ADD COLUMN IF NOT EXISTS qty_processed int;

-- ---- order to cash: purchase order / sales order, proforma invoice, tax invoice, each with its own lines
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS work_known boolean NOT NULL DEFAULT true;   -- false: nothing on record says whether it was new roll or jobwork (shown as NA until someone sets it)
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;   -- the person has read through this enquiry's journey and it is right
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS so_no text;            -- our sales order number for this PO
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS order_status text;     -- 'active' (not yet dispatched) | 'dispatched' | null: not said yet
ALTER TABLE purchase_orders ALTER COLUMN order_status SET DEFAULT 'active'; -- a PO uploaded from now on is a running order
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS received_via text;     -- email | whatsapp | post | manual
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS delivery_terms text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS payment_terms text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ai_read_at timestamptz;

ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS po_id int REFERENCES purchase_orders(id) ON DELETE SET NULL;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS quote_id int REFERENCES quotes(id) ON DELETE SET NULL;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS unit_id int REFERENCES units(id);
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'INR';
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS gst_pct double precision NOT NULL DEFAULT 18;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS po_ref text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS po_date date;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS attn text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS bill_to_name text;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS md_shared_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS mgr_shared_at timestamptz;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS md_ok_via text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS bill_to_place text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS show_total boolean NOT NULL DEFAULT false;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS spec jsonb;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS ai_notes text;
CREATE TABLE IF NOT EXISTS client_addresses (id serial PRIMARY KEY, client_id int NOT NULL REFERENCES clients(id) ON DELETE CASCADE, address text, city text, state text, gst_no text, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS address_id int REFERENCES client_addresses(id) ON DELETE SET NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS mfg jsonb;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS internal_notes text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sales_name text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sales_phone text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS gst_terms text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS working_sheet_url text;   -- where the quotation was costed (a Google Sheet)
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS working_note text;        -- what was changed and why
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS made_from text;   -- 'costing' (made from the costing sheet) | 'direct' (no costing sheet) | NULL (never recorded)
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS title text;
CREATE TABLE IF NOT EXISTS mail_reads (gmail_msg_id text PRIMARY KEY, result jsonb NOT NULL, read_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE mail_reads ADD COLUMN IF NOT EXISTS brief jsonb;
CREATE TABLE IF NOT EXISTS mail_ai_read (
  thread_hex text PRIMARY KEY,
  nmsg int NOT NULL,
  read jsonb NOT NULL,
  at timestamptz DEFAULT now(),
  model text
);
CREATE TABLE IF NOT EXISTS mail_action_done (
  thread_hex text NOT NULL,
  label text NOT NULL,
  ok boolean NOT NULL,
  why text,
  at timestamptz DEFAULT now(),
  PRIMARY KEY (thread_hex, label)
);
ALTER TABLE mail_action_done ADD COLUMN IF NOT EXISTS msgs text;
CREATE TABLE IF NOT EXISTS mail_block (
  pattern text PRIMARY KEY,
  reason text,
  added_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mail_guess_unlinked (
  gmail_msg_id text,
  enquiry_id int,
  matched_by text,
  thread_hex text,
  at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mail_label_state2 (
  thread_hex text PRIMARY KEY,
  applied jsonb NOT NULL DEFAULT '[]',
  manual_stage text,
  at timestamptz DEFAULT now()
);
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS binned_at timestamptz;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS arrived_to text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS ai_cat text;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
CREATE OR REPLACE FUNCTION enq_assigned() RETURNS trigger AS $$
BEGIN
  IF NEW.sales_manager_id IS NULL THEN NEW.assigned_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.sales_manager_id IS DISTINCT FROM NEW.sales_manager_id THEN NEW.assigned_at := now();
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS enq_assigned_t ON enquiries;
CREATE TRIGGER enq_assigned_t BEFORE INSERT OR UPDATE OF sales_manager_id ON enquiries FOR EACH ROW EXECUTE FUNCTION enq_assigned();
ALTER TABLE clients ADD COLUMN IF NOT EXISTS sales_manager_id int REFERENCES app_users(id);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS second_manager_id int REFERENCES app_users(id);
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS second_manager_id int REFERENCES app_users(id);
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS doc_json text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS md_shared_at timestamptz;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS mgr_shared_at timestamptz;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS approved_by int;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS md_ok_via text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS sent_to text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS email_link text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS share_token text;
-- the order details read from a PO (all optional): who it is billed to, where it goes, the terms, and for jobwork the job card / challan the rollers came in on
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS delivery_date date;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_name text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_address text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS gst_no text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS contact text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS delivery_address text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS job_card_no text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS challan_in_no text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS challan_in_date date;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS received_on date;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS unit text;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS extra_json text;   -- fields the person added by hand: [{label, value}]
-- the order lines of a PO: what was ordered, the kind of work, the size, how many, at what rate (compared with the quotation and the PI)
CREATE TABLE IF NOT EXISTS po_lines (
  id serial PRIMARY KEY, po_id int NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE, line_no int NOT NULL DEFAULT 1,
  description text, roller text, work text, dia double precision, fl double precision, qty double precision, rate double precision, hsn text
);
CREATE INDEX IF NOT EXISTS po_lines_po ON po_lines(po_id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS ref_no text;           -- UTR / cheque number
ALTER TABLE payments ADD COLUMN IF NOT EXISTS pay_by text;           -- NEFT, RTGS, cheque...
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS advance_ref text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS advance_by text;
CREATE OR REPLACE FUNCTION enq_default_mgr() RETURNS trigger AS $$
BEGIN
  IF NEW.sales_manager_id IS NULL THEN NEW.sales_manager_id := (SELECT sales_manager_id FROM clients WHERE id=NEW.client_id); END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS enq_a_default_mgr_t ON enquiries;
CREATE TRIGGER enq_a_default_mgr_t BEFORE INSERT ON enquiries FOR EACH ROW EXECUTE FUNCTION enq_default_mgr();
CREATE OR REPLACE FUNCTION inv_stage_sync() RETURNS trigger AS $$
BEGIN
  IF NEW.tally_guid IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM invoices WHERE enquiry_id=NEW.enquiry_id AND settled IS NOT TRUE) THEN
      UPDATE enquiries SET stage='paid' WHERE id=NEW.enquiry_id AND stage IN ('invoiced','enquiry');
    ELSE
      UPDATE enquiries SET stage='invoiced' WHERE id=NEW.enquiry_id AND stage='paid';
    END IF;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS inv_stage_sync_t ON invoices;
CREATE TRIGGER inv_stage_sync_t AFTER INSERT OR UPDATE OF settled ON invoices FOR EACH ROW EXECUTE FUNCTION inv_stage_sync();
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS rate_sqcm double precision;
ALTER TABLE enquiry_rolls ADD COLUMN IF NOT EXISTS price_each double precision;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS terms_hint jsonb;   -- delivery / payment / validity the client asked for, read from their message
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS editor jsonb;   -- the quotation editor's full state, so a saved quotation can be opened and edited exactly
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS own_pdf boolean NOT NULL DEFAULT false;   -- the quotation was made outside the app: its own PDF file is the one shown and mailed, never a rebuilt copy
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS share_token text;   -- unguessable link that opens the quotation PDF (sent on WhatsApp)
CREATE INDEX IF NOT EXISTS email_att_path_idx ON email_attachments(saved_path);
CREATE INDEX IF NOT EXISTS emails_enq_dir_idx ON emails(enquiry_id, direction, classification);
CREATE TABLE IF NOT EXISTS tally_bills (
  id serial PRIMARY KEY, unit text NOT NULL, party text NOT NULL, client_id int REFERENCES clients(id) ON DELETE SET NULL,
  bill_ref text, bill_date date, due_date date, pending double precision NOT NULL, overdue_days int, as_of date NOT NULL
);
CREATE INDEX IF NOT EXISTS tally_bills_ref ON tally_bills(bill_ref);
CREATE TABLE IF NOT EXISTS automap_log (
  id serial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,                 -- quote | po | pi | invoice | payment
  enquiry_id int REFERENCES enquiries(id) ON DELETE SET NULL, client_id int,
  ref_id int, detail text, amount double precision,
  seen boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS drawing_reads (path text PRIMARY KEY, result jsonb NOT NULL, read_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS bill_to_name text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS bill_to_name text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS terms text;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS advance_due double precision;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS advance_date date;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS revision int NOT NULL DEFAULT 0;   -- 0 = first version of this PI number, 1.. = revised versions
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS revision_note text;                    -- what changed from the version before
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS handed_at timestamptz;                    -- given to the sales manager / MD, not yet sent to the client
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS sent_via text;       -- email | whatsapp | hand | not_sent
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS sent_on date;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS source text DEFAULT 'app';
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS ai_read_at timestamptz;
ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS details_json text;           -- every other field of an uploaded PI (reference, tax split, payment, bank, extra fields)
CREATE TABLE IF NOT EXISTS pi_lines (
  id serial PRIMARY KEY, pi_id int NOT NULL REFERENCES proforma_invoices(id) ON DELETE CASCADE,
  line_no int NOT NULL, description text NOT NULL, qty double precision NOT NULL DEFAULT 1, rate double precision NOT NULL DEFAULT 0, per text DEFAULT 'Each', hsn text
);

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS unit_id int REFERENCES units(id);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS dispatch_id int REFERENCES jw_dispatches(id) ON DELETE SET NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS po_ref text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS po_date date;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS challan_ref text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS gst_pct double precision NOT NULL DEFAULT 18;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS place_of_supply text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS interstate boolean NOT NULL DEFAULT false;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS other_charges double precision NOT NULL DEFAULT 0;   -- packing / freight, taxable
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS other_label text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'issued';             -- draft | issued
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS source text DEFAULT 'app';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS invoice_lines (
  id serial PRIMARY KEY, invoice_id int NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line_no int NOT NULL, description text NOT NULL, hsn text, qty double precision NOT NULL DEFAULT 1, rate double precision NOT NULL DEFAULT 0, per text DEFAULT 'Nos',
  roller_id int REFERENCES jobcard_rollers(id) ON DELETE SET NULL
);

-- costing dashboards (New Roller / Job Work): the lookup tables (versioned, editable) and one costing per enquiry roller line
CREATE TABLE IF NOT EXISTS cost_tables (
  name text NOT NULL, version int NOT NULL, effective_from date NOT NULL DEFAULT current_date,
  data jsonb NOT NULL, created_by int REFERENCES app_users(id), created_at timestamptz NOT NULL DEFAULT now(), note text,
  PRIMARY KEY (name, version)
);
CREATE TABLE IF NOT EXISTS enquiry_costings (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  roll_id int REFERENCES enquiry_rolls(id) ON DELETE CASCADE,
  kind text NOT NULL,                              -- new_roll | job_work
  inputs jsonb NOT NULL,                           -- every input as shown, including typed values
  typed jsonb NOT NULL DEFAULT '[]'::jsonb,        -- names of the fields a person typed over
  table_versions jsonb NOT NULL,                   -- which version of each lookup table was used
  result jsonb NOT NULL,                           -- everything the cost function returned
  total double precision,                          -- one roller; null = NA
  status text NOT NULL DEFAULT 'draft',            -- draft | approved
  approved_by int REFERENCES app_users(id), approved_at timestamptz, approved_total double precision,
  updated_by int REFERENCES app_users(id), updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS enquiry_costings_one ON enquiry_costings (enquiry_id, COALESCE(roll_id, 0));
-- kept versions of a costing (the original and each one tried while discussing a discount): never overwritten
-- a roller line taken off an enquiry with the x on the costing sheet: the line and its costing as they were, so it can be brought back
CREATE TABLE IF NOT EXISTS removed_rolls (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL,
  roll_id int NOT NULL,
  data jsonb NOT NULL,
  removed_by int,
  removed_at timestamptz NOT NULL DEFAULT now()
);

-- a PI version taken away with the Remove button on the PI page: the PI and its lines as they were, so it can be brought back
CREATE TABLE IF NOT EXISTS removed_pis (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL,
  pi_id int NOT NULL,
  data jsonb NOT NULL,
  removed_by int,
  removed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS costing_versions (
  id serial PRIMARY KEY,
  enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  roll_id int,
  kind text NOT NULL,
  label text NOT NULL,
  note text,
  inputs jsonb NOT NULL,
  typed jsonb NOT NULL DEFAULT '[]'::jsonb,
  table_versions jsonb NOT NULL,
  result jsonb NOT NULL,
  total double precision,
  final_price double precision,
  is_original boolean NOT NULL DEFAULT false,
  created_by int REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS costing_versions_enq ON costing_versions (enquiry_id);
-- what a saved costing column held before it was changed
CREATE TABLE IF NOT EXISTS costing_version_history (
  id serial PRIMARY KEY,
  version_id int NOT NULL,
  enquiry_id int NOT NULL,
  roll_id int,
  label text,
  note text,
  inputs jsonb NOT NULL,
  typed jsonb NOT NULL DEFAULT '[]'::jsonb,
  table_versions jsonb NOT NULL,
  result jsonb NOT NULL,
  total double precision,
  final_price double precision,
  changed_by int,
  changed_at timestamptz NOT NULL DEFAULT now()
);
-- nothing saved is ever lost: what a costing or quotation held before it was changed or deleted is kept here, whatever screen or script changed it
CREATE TABLE IF NOT EXISTS saved_history (
  id serial PRIMARY KEY,
  tbl text NOT NULL,
  row_id int NOT NULL,
  data jsonb NOT NULL,
  op text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_history_row ON saved_history (tbl, row_id);
CREATE OR REPLACE FUNCTION keep_before_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO saved_history (tbl, row_id, data, op) VALUES (TG_TABLE_NAME, OLD.id, to_jsonb(OLD), 'deleted');
    RETURN OLD;
  END IF;
  IF to_jsonb(OLD) IS DISTINCT FROM to_jsonb(NEW) THEN
    INSERT INTO saved_history (tbl, row_id, data, op) VALUES (TG_TABLE_NAME, OLD.id, to_jsonb(OLD), 'changed');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS keep_history_t ON enquiry_costings;
CREATE TRIGGER keep_history_t BEFORE UPDATE OR DELETE ON enquiry_costings FOR EACH ROW EXECUTE FUNCTION keep_before_change();
DROP TRIGGER IF EXISTS keep_history_t ON costing_versions;
CREATE TRIGGER keep_history_t BEFORE UPDATE OR DELETE ON costing_versions FOR EACH ROW EXECUTE FUNCTION keep_before_change();
DROP TRIGGER IF EXISTS keep_history_t ON quotes;
CREATE TRIGGER keep_history_t BEFORE UPDATE OR DELETE ON quotes FOR EACH ROW EXECUTE FUNCTION keep_before_change();
DROP TRIGGER IF EXISTS keep_history_t ON quote_lines;
CREATE TRIGGER keep_history_t BEFORE UPDATE OR DELETE ON quote_lines FOR EACH ROW EXECUTE FUNCTION keep_before_change();
-- sign-in: each person has a username and a password (kept only as a salted hash)
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS must_change boolean NOT NULL DEFAULT false;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS last_login timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS app_users_username ON app_users (lower(username)) WHERE username IS NOT NULL;

-- company names are found whatever the dots, spaces, dashes or '&' (mp board finds M.P BOARD AND PAPER MILL)
CREATE OR REPLACE FUNCTION name_match(hay text, q text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $fn$
  SELECT COALESCE(hay ILIKE q, false)
      OR COALESCE(replace(hay,'.','') ILIKE q, false)
      OR (length(x.cq) >= 4 AND x.ch LIKE '%' || x.cq || '%')
      OR (btrim(coalesce(q,''),'% ') ~* '^[a-z]( [a-z])+$' AND x.ch LIKE x.cq || '%')
  FROM (SELECT regexp_replace(replace(lower(coalesce(q,'')),'&','and'),'[^a-z0-9]+','','g') AS cq,
               regexp_replace(replace(lower(coalesce(hay,'')),'&','and'),'[^a-z0-9]+','','g') AS ch) x
$fn$;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS mail_note text;
`;
