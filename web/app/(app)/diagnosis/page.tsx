import type { Metadata } from "next";
import { DiagnosisPanel } from "@/components/diagnosis/DiagnosisPanel";
import { DiseaseGuide } from "@/components/diagnosis/DiseaseGuide";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Disease diagnosis" };

export default function DiagnosisPage() {
  return (
    <>
      <PageHeader
        title="Disease diagnosis"
        description="Research demo: upload a tobacco leaf image to get a model estimate. Not a field diagnosis."
      />
      <DiagnosisPanel />
      <DiseaseGuide />
    </>
  );
}
