import { createFileRoute } from "@tanstack/react-router";
import { DocumentPage } from "@/components/document-page";
import source from "../../docs/help.md?raw";

export const Route = createFileRoute("/_docs/help")({
  component: () => <DocumentPage title="Help" source={source} />,
});
