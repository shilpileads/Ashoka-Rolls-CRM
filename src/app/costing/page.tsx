import { query } from "@/lib/db";
import { PageHead } from "@/components/ui";
import NewRollCosting from "@/components/NewRollCosting";

export const dynamic = "force-dynamic";

export default async function Costing() {
  const [steel, rates] = await Promise.all([
    query<{ kind: string; label: string; rs_per_kg: number }>("SELECT kind, label, rs_per_kg::float8 AS rs_per_kg FROM steel_rates ORDER BY kind, rs_per_kg"),
    query<{ id: number; work_type: string; roll_type: string; coating: string; min_rate: string; std_rate: string }>("SELECT id, work_type, roll_type, coating, min_rate::text, std_rate::text FROM rate_card WHERE roll_type IS NOT NULL ORDER BY roll_type, coating"),
  ]);
  return (
    <>
      <PageHead title="New roll costing" sub="Type the inputs in the yellow boxes. Every formula is shown with your numbers in it, and the price comes out at the bottom." />
      <NewRollCosting steel={steel} rates={rates} />
    </>
  );
}
