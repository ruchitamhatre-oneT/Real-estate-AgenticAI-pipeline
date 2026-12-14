import { getView } from "@/lib/athena";
import { ErrorBox } from "@/components/ui";
import { fourdIds } from "@/lib/fourd";
import ProjectsView from "./ProjectsView";

export const dynamic = "force-dynamic";

export default async function Projects() {
  const { data, error } = await getView("con_project_scorecard");
  if (error || !data) return <><h1>All Projects</h1><ErrorBox message={error} /></>;
  return <ProjectsView rows={data} fourd={fourdIds()} />;
}
