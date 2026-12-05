import { listSampleSummaries } from "@/lib/samples";
import { QuizBuilderClient } from "@/components/QuizBuilderClient";

export default function HomePage() {
  const samples = listSampleSummaries();
  return <QuizBuilderClient samples={samples} />;
}
