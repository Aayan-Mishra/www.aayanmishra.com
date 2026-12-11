import { Briefcase, FlaskConical, FolderGit2, GraduationCap, Mail, User, Wrench } from "lucide-react";

export const sections = [
  { id: "about", label: "About", icon: User },
  { id: "experience", label: "Experience", icon: Briefcase },
  { id: "projects", label: "Projects", icon: FolderGit2 },
  { id: "research", label: "Research", icon: FlaskConical },
  { id: "education", label: "Education", icon: GraduationCap },
  { id: "skills", label: "Skills", icon: Wrench },
  { id: "contact", label: "Contact", icon: Mail },
] as const;

export type SectionId = (typeof sections)[number]["id"];
