/** Options from a list of values and their labels. */
export const options = (list: Record<string, string>) =>
  Object.entries(list).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ))
