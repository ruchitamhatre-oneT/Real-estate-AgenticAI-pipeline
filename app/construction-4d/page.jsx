import { redirect } from "next/navigation";
import { fourdIds } from "@/lib/fourd";

// Old entry point. 4D now lives on each project page.
export default function Construction4D() {
  redirect(`/projects/${fourdIds()[0]}`);
}
