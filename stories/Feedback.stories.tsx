import { AlertCircle, Info } from "lucide-react";
import { Alert, AlertTitle, AlertDescription } from "@/ui/components/ui/alert";
import { Badge } from "@/ui/components/ui/badge";
import { Skeleton } from "@/ui/components/ui/skeleton";
import { Spinner } from "@/ui/components/ui/spinner";
import { Avatar, AvatarFallback } from "@/ui/components/ui/avatar";
import { Button } from "@/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/ui/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/components/ui/popover";
import { Sample, Specimen } from "./specimen";

export default { title: "Components/Feedback" };
export function Alerts() {
  return (
    <Specimen title="Alerts">
      <Sample label="Information">
        <Alert>
          <Info />
          <AlertTitle>New version available</AlertTitle>
          <AlertDescription>Reload to use the latest version.</AlertDescription>
        </Alert>
      </Sample>
      <Sample label="Error">
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Search failed</AlertTitle>
          <AlertDescription>Try again in a moment.</AlertDescription>
        </Alert>
      </Sample>
    </Specimen>
  );
}
export function Indicators() {
  return (
    <Specimen title="Indicators">
      <Sample label="Badges">
        {(["default", "secondary", "outline", "subtle", "success", "error", "muted"] as const).map(
          (variant) => (
            <Badge key={variant} variant={variant}>
              {variant}
            </Badge>
          ),
        )}
      </Sample>
      <Sample label="Loading">
        <Spinner />
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-12 w-full" />
      </Sample>
      <Sample label="Avatar">
        <Avatar>
          <AvatarFallback>Q</AvatarFallback>
        </Avatar>
      </Sample>
    </Specimen>
  );
}
export function Popups() {
  return (
    <Specimen title="Popups">
      <Sample label="Tooltip">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger render={<Button />}>hover or focus</TooltipTrigger>
            <TooltipContent>Copy link</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </Sample>
      <Sample label="Popover">
        <Popover>
          <PopoverTrigger render={<Button />}>search tips</PopoverTrigger>
          <PopoverContent>Use quotes to search for an exact title.</PopoverContent>
        </Popover>
      </Sample>
    </Specimen>
  );
}
