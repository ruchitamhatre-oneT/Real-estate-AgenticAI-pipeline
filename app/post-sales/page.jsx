import { getView } from "@/lib/athena";
import { byId, sum } from "@/lib/format";
import { buildCollections, buildPossessions, buildSnags } from "@/lib/postsales";
import { ErrorBox } from "@/components/ui";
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
  const error = sc.error || inst.error || inv.error || pos.error || hse.error;
  if (error) return <><h1>Post-Sales</h1><ErrorBox message={error} /></>;

  return (
    <PostSalesView
      collections={buildCollections(inst.data, sum(inv.data, "sold_value_sar"))}
      construction={[...sc.data].sort(byId)}
      possessions={buildPossessions(pos.data, inv.data)}
      snags={buildSnags(hse.data, inv.data, sc.data)}
      tickets={tickets}
    />
  );
}
