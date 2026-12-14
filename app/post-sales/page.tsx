import { getView } from "@/lib/athena";
import { byId, sum } from "@/lib/format";
import { buildCollections, buildPossessions, buildSnags } from "@/lib/postsales";
import { ErrorBox } from "@/components/ui";
import { loaded } from "@/lib/types";
import PostSalesView from "./PostSalesView";

export const dynamic = "force-dynamic";

export default async function PostSales() {
  const [sc, inst, inv, pos, hse, tickets] = await Promise.all([
    getView("con_project_scorecard"),
    getView("re_installments"),
    getView("re_inventory_summary"),
    getView("re_possessions"),
    getView("con_hse_quality"),
    getView("re_customer_service_summary"), // optional: dummy tickets from the pipeline
  ]);
  const r = loaded(sc, inst, inv, pos, hse);
  if (!r.rows) return <><h1>Post-Sales</h1><ErrorBox message={r.error} /></>;
  const [scRows, instRows, invRows, posRows, hseRows] = r.rows;

  return (
    <PostSalesView
      collections={buildCollections(instRows, sum(invRows, "sold_value_sar"))}
      construction={[...scRows].sort(byId)}
      possessions={buildPossessions(posRows, invRows)}
      snags={buildSnags(hseRows, invRows, scRows)}
      tickets={tickets}
    />
  );
}
