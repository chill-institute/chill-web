import { Check, Download, Search, X } from "lucide-react";
import { Button, ButtonLink } from "@/ui/components/ui/button";
import { IconButton } from "@/ui/components/icon-button";
import { CopyButton } from "@/ui/components/copy-button";
import { Checkbox } from "@/ui/components/ui/checkbox";
import { Switch } from "@/ui/components/ui/switch";
import { Input } from "@/ui/components/ui/input";
import { Field, FieldLabel } from "@/ui/components/ui/field";
import { NativeSelect } from "@/ui/components/ui/native-select";
import { Textarea } from "@/ui/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/ui/components/ui/tabs";
import { Spinner } from "@/ui/components/ui/spinner";
import { Sample, Specimen } from "./specimen";

export default { title: "Components/Controls" };
export function Buttons() {
  return (
    <Specimen title="Buttons">
      <Sample label="Actions">
        <Button>go back</Button>
        <Button variant="primary">
          <Download />
          send to put.io
        </Button>
        <Button variant="ghost">cancel</Button>
      </Sample>
      <Sample label="Sizes">
        <Button size="sm">small</Button>
        <Button>default</Button>
        <Button size="hero">sign in with put.io</Button>
      </Sample>
      <Sample label="Links">
        <ButtonLink href="#links">go home</ButtonLink>
        <ButtonLink href="#links" variant="primary">
          install chill
        </ButtonLink>
        <Button variant="link">learn more</Button>
      </Sample>
      <Sample label="Feedback">
        <Button disabled>
          <Spinner />
          sending
        </Button>
        <Button variant="done">
          <Check />
          sent
        </Button>
        <Button variant="off" disabled>
          unavailable
        </Button>
      </Sample>
      <Sample label="Icons">
        <Button aria-label="Search" size="icon">
          <Search />
        </Button>
        <IconButton aria-label="Close">
          <X />
        </IconButton>
        <CopyButton value="https://example.invalid/film" />
        <CopyButton variant="icon" value="https://example.invalid/film" />
      </Sample>
    </Specimen>
  );
}
export function Fields() {
  return (
    <Specimen title="Fields">
      <Sample label="Search">
        <Field>
          <FieldLabel htmlFor="query">What can we hook you up with?</FieldLabel>
          <Input id="query" placeholder="Search releases" />
        </Field>
      </Sample>
      <Sample label="Validation">
        <Input aria-label="Invalid title" defaultValue="Missing year" aria-invalid />
        <Input aria-label="Disabled title" disabled value="Unavailable" readOnly />
      </Sample>
      <Sample label="Selection">
        <NativeSelect aria-label="Release order">
          <option>Popularity</option>
          <option>Release date</option>
          <option>Rating</option>
        </NativeSelect>
      </Sample>
      <Sample label="Notes">
        <Textarea aria-label="Notes" placeholder="Why did you pick this title?" />
      </Sample>
    </Specimen>
  );
}
export function Toggles() {
  return (
    <Specimen title="Toggles">
      <Sample label="Checkboxes">
        <Checkbox aria-label="Enabled" defaultChecked />
        <Checkbox aria-label="Mixed" indeterminate />
        <Checkbox aria-label="Unchecked" />
        <Checkbox aria-label="Unavailable" disabled />
      </Sample>
      <Sample label="Switches">
        <Switch aria-label="Enabled" defaultChecked />
        <Switch aria-label="Off" />
        <Switch aria-label="Unavailable" disabled />
      </Sample>
      <Sample label="Tabs">
        <Tabs defaultValue="1">
          <TabsList>
            {[1, 2, 3].map((n) => (
              <TabsTrigger key={n} value={String(n)}>
                Season {n}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </Sample>
    </Specimen>
  );
}
