/** Why a change was refused, one line per problem, announced to screen readers. */
export function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert" style={{ color: "#c62828", margin: "8px 0", paddingLeft: 20 }}>
      {errors.map((error) => (
        <li key={error}>{error}</li>
      ))}
    </ul>
  );
}
