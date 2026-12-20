import { createRoot } from "react-dom/client";
import "../styles.css";
import { NotebookCanvas } from "./NotebookCanvas";

const root = document.getElementById("root");
if (root) createRoot(root).render(<NotebookCanvas memberId="preview" exerciseId="fractions" title="Canvas preview" exercise="Calculate 2/3 + 1/4. This preview saves on this device." onExport={(image) => {
  const url = URL.createObjectURL(image);
  const link = document.createElement("a");
  link.href = url;
  link.download = "notebook-preview.png";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}} />);
