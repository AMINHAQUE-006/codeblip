import React from "react";
import { createRoot } from "react-dom/client";

function App() {
  return (
    <main>
      <h1>Hello, CodeBlip!</h1>
      <p>Edit src/main.jsx to get started.</p>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
