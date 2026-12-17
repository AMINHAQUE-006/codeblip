import { Atom, CodeXml, Hexagon } from "lucide-react";

export const environments = [
  {
    id: "html-css-js",
    label: "HTML, CSS & JS",
    description: "Web fundamentals",
    icon: CodeXml,
    color: "web",
  },
  {
    id: "nodejs",
    label: "Node.js",
    description: "JavaScript runtime",
    icon: Hexagon,
    color: "node",
  },
  {
    id: "react",
    label: "React",
    description: "Frontend library",
    icon: Atom,
    color: "react",
  },
] as const;

export function Environments() {
  return (
    <section className="environments" aria-labelledby="environments-title">
      <h2 id="environments-title" className="section-label">
        Available environments
      </h2>
      <div className="env-list">
        {environments.map(({ id, label, description, color, icon: Icon }) => (
          <div className="env-item" key={id}>
            <span className={"env-icon " + color}>
              <Icon size={22} />
            </span>
            <div>
              <strong>{label}</strong>
              <small>{description}</small>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
