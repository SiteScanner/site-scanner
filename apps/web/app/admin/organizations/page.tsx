import { redirect } from "next/navigation";

export default function LegacyAdminOrganizationsRedirect() {
  redirect("/admin/users");
}
