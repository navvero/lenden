import { memo } from "react";

type SvgProps = React.ComponentPropsWithoutRef<"svg">;

export const TableIcon = memo(({ className, ...props }: SvgProps) => {
  return (
    <svg
      width="24"
      height="24"
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4 4C2.89543 4 2 4.89543 2 6V18C2 19.1046 2.89543 20 4 20H20C21.1046 20 22 19.1046 22 18V6C22 4.89543 21.1046 4 20 4H4ZM4 6H20V8H4V6ZM4 10H10V14H4V10ZM4 16H10V18H4V16ZM12 10H20V14H12V10ZM12 16H20V18H12V16Z"
        fill="currentColor"
      />
    </svg>
  );
});

TableIcon.displayName = "TableIcon";
