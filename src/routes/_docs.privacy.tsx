import { createFileRoute } from "@tanstack/react-router";
import { DocumentPage } from "@/components/document-page";
import source from "../../docs/privacy.md?raw";

export const Route = createFileRoute("/_docs/privacy")({
  component: () => <DocumentPage title="Privacy" source={source} />,
});
