export function DeleteButton({
  action,
  label = "Delete",
}: {
  action: () => Promise<void>;
  label?: string;
}) {
  return (
    <form action={action}>
      <button className="button button-danger" type="submit">
        {label}
      </button>
    </form>
  );
}
