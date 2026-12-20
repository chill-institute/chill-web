import { useState } from "react";
import { ArrowLeft, ArrowRight, Compass } from "lucide-react";
import { Button } from "@/ui/components/ui/button";
import { PosterCard } from "@/ui/components/poster-card";
import { StatusPanel } from "@/ui/components/status-panel";
import { AuthPage } from "@/ui/components/auth-page";
import { EmptyState } from "@/ui/components/empty-state";
import { ResponsiveModal } from "@/ui/components/responsive-modal";
import { InstituteFooter } from "@/ui/components/institute-footer";
import { Specimen, Sample } from "./specimen";

export default { title: "Patterns/Layout" };
export function PosterCards() {
  return (
    <Specimen title="Poster cards">
      <Sample label="Catalog">
        <div className="grid w-full grid-cols-2 gap-4">
          <PosterCard
            title="Synthetic Feature Alpha"
            year="2010"
            image="/test/poster.svg"
            rating="8.8"
          />
          <PosterCard title="A title that spans multiple lines without a poster" year="2025" />
        </div>
      </Sample>
    </Specimen>
  );
}
export function EmptyResults() {
  return (
    <EmptyState
      icon="🤠"
      title="Well, we found absolutely nothing."
      description="Try a different title."
    />
  );
}
export function Status() {
  return (
    <StatusPanel
      title="Page not found"
      description="Check the address and try again."
      icon={<Compass />}
    >
      <Button variant="primary">
        <ArrowLeft data-icon="inline-start" />
        go back
      </Button>
    </StatusPanel>
  );
}
export function BrandedPanel() {
  return (
    <AuthPage title="Welcome to The Institute">
      <Button variant="primary" size="hero">
        sign in with put.io
        <ArrowRight data-icon="inline-end" />
      </Button>
    </AuthPage>
  );
}
export function ModalAndDrawer() {
  const [open, setOpen] = useState(true);
  return (
    <main className="p-6">
      <Button onClick={() => setOpen(true)}>open details</Button>
      <ResponsiveModal open={open} onOpenChange={setOpen} title="Release details" showCloseButton>
        <div className="flex flex-col gap-4 p-6">
          <h2>Synthetic Feature Alpha</h2>
          <p>2010 · 1080p · 2 GB</p>
          <Button onClick={() => setOpen(false)}>close</Button>
        </div>
      </ResponsiveModal>
    </main>
  );
}
export function Footer() {
  return <InstituteFooter />;
}
