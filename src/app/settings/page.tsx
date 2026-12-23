import { query } from "@/lib/db";
import { addUser, removeUser, saveSettings, saveUser } from "@/lib/actions";
import ConfirmForm from "@/components/ConfirmForm";
import { Card, Field, PageHead, btnCls, inputCls } from "@/components/ui";

const LABELS: Record<string, string> = {
  margin_pct: "Default value addition % (new roll)",
  gst_pct: "Default GST %",
  quote_due_hours: "Quote due within (hours)",
  quote_next_number: "Minimum next quote number (series floor)",
  terms_validity: "Default validity",
  terms_delivery: "Default delivery",
  terms_rate: "Default rate basis",
  terms_gst: "Default GST line",
  terms_payment: "Default payment terms",
};

export default async function Settings() {
  const [settings, users, units] = await Promise.all([
    query<{ key: string; value: string }>("SELECT key,value FROM settings ORDER BY key"),
    query<{ id: number; name: string; email: string | null; role: string; phone: string | null; active: boolean }>("SELECT id,name,email,role,phone,active FROM app_users ORDER BY active DESC, id"),
    query<{ code: string; name: string; gst_no: string; address: string }>("SELECT code,name,gst_no,address FROM units ORDER BY id"),
  ]);
  return (
    <>
      <PageHead title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Defaults">
          <form action={saveSettings} className="space-y-3">
            {settings.filter((s) => LABELS[s.key]).map((s) => (
              <Field key={s.key} label={LABELS[s.key]}><input name={`s_${s.key}`} defaultValue={s.value} className={inputCls} /></Field>
            ))}
            <button className={btnCls}>Save</button>
          </form>
        </Card>
        <div className="space-y-4">
          <Card title="Team and sales managers">
            <div className="mb-3 space-y-2">
              {users.map((u) => (
                <div key={u.id} className={`flex flex-wrap items-center gap-2 border-t border-stone-200 pt-2 first:border-0 first:pt-0 ${u.active ? "" : "opacity-60"}`}>
                  <form action={saveUser} className="flex flex-1 flex-wrap items-center gap-1.5">
                    <input type="hidden" name="id" value={u.id} />
                    <input name="name" defaultValue={u.name} className={inputCls + " w-36"} />
                    <input name="phone" defaultValue={u.phone ?? ""} placeholder="Phone" className={inputCls + " w-32"} />
                    <input name="email" defaultValue={u.email ?? ""} placeholder="Email" className={inputCls + " w-44"} />
                    <select name="role" defaultValue={u.role} className={inputCls + " w-28"}><option value="sales">Sales manager</option><option value="admin">Admin</option><option value="viewer">Viewer</option></select>
                    <label className="flex items-center gap-1 text-xs text-stone-900"><input type="checkbox" name="active" defaultChecked={u.active} /> Active</label>
                    <button className={btnCls}>Save</button>
                  </form>
                  <ConfirmForm action={removeUser} confirmText={`Remove ${u.name}? If they are on any enquiry or quotation they are only switched off, otherwise deleted.`}>
                    <input type="hidden" name="id" value={u.id} />
                    <button className="rounded border border-stone-400 px-2 py-1 text-xs text-stone-900 hover:border-red-700 hover:text-red-700">Remove</button>
                  </ConfirmForm>
                </div>
              ))}
            </div>
            <form action={addUser} className="grid grid-cols-2 gap-2 border-t border-stone-300 pt-3 md:grid-cols-5">
              <input name="name" placeholder="Name" className={inputCls} required />
              <input name="phone" placeholder="Phone" className={inputCls} />
              <input name="email" placeholder="Email" className={inputCls} />
              <select name="role" className={inputCls}><option value="sales">Sales manager</option><option value="admin">Admin</option><option value="viewer">Viewer</option></select>
              <button className={btnCls}>Add</button>
            </form>
            <p className="mt-2 text-xs text-stone-700">Only "Sales manager" people appear in the sales manager list on enquiries. Phone is used for the WhatsApp links.</p>
          </Card>
          <Card title="Units (letterhead on quotations)">
            {units.map((u) => <div key={u.code} className="border-t border-stone-100 py-2 text-sm first:border-0"><b>{u.name}</b><div className="text-xs text-stone-500">GST {u.gst_no} · {u.address}</div></div>)}
          </Card>
        </div>
      </div>
    </>
  );
}
