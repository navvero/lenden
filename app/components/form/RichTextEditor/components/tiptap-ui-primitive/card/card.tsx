import { cn } from "~/components/form/RichTextEditor/lib/tiptap-utils";

function Card({ className, ref, ...props }: React.ComponentProps<"div">) {
  return <div ref={ref} className={cn("tiptap-card", className)} {...props} />;
}

function CardBody({ className, ref, ...props }: React.ComponentProps<"div">) {
  return <div ref={ref} className={cn("tiptap-card-body", className)} {...props} />;
}

function CardItemGroup({
  className,
  orientation = "vertical",
  ref,
  ...props
}: React.ComponentProps<"div"> & {
  orientation?: "horizontal" | "vertical";
}) {
  return (
    <div ref={ref} data-orientation={orientation} className={cn("tiptap-card-item-group", className)} {...props} />
  );
}

export { Card, CardBody, CardItemGroup };
