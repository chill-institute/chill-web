import { UserErrorAlert } from "@/auth/components/user-error-alert";
type Props = {
  query: { error: unknown; isFetching: boolean; refetch: () => Promise<unknown> };
  className?: string;
};

export function CatalogReadError({ query, className }: Props) {
  return (
    <UserErrorAlert
      className={className}
      error={query.error}
      pending={query.isFetching}
      onRetry={() => void query.refetch()}
    />
  );
}
