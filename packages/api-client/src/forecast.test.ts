import { describe, expect, it, vi } from "vitest";
import { createForecastApi, finalScore, letterFor, type GradeScale } from "./forecast.js";
import { createApiClient } from "./index.js";

const SCALE: GradeScale = {
  admission_weight: 0.6,
  exam_weight: 0.4,
  pass_mark: 50,
  letters: [
    { letter: "A", from_score: 95 },
    { letter: "A-", from_score: 90 },
    { letter: "B+", from_score: 85 },
    { letter: "B", from_score: 80 },
    { letter: "B-", from_score: 75 },
    { letter: "C+", from_score: 70 },
    { letter: "C", from_score: 65 },
    { letter: "C-", from_score: 60 },
    { letter: "D+", from_score: 55 },
    { letter: "D", from_score: 50 },
    { letter: "F", from_score: 0 },
  ],
};

describe("finalScore and letterFor", () => {
  it("counts like the server, rounding half up to one decimal", () => {
    expect(finalScore(SCALE, 75, 90)).toBe(81);
    expect(finalScore(SCALE, 75.5, 61)).toBe(69.7);
    expect(finalScore(SCALE, 70.9, 81)).toBe(74.9); // 74.94
    expect(finalScore(SCALE, 75, 88)).toBe(80.2);
  });

  it("reads the letter from the rounded score and fails without admission or exam", () => {
    expect(letterFor(SCALE, 75, 88)).toBe("B");
    expect(letterFor(SCALE, 74.9, 75)).toBe("C+"); // 74.9, a B- needs 75
    expect(letterFor(SCALE, 90, 88)).toBe("B+"); // 89.2
    expect(letterFor(SCALE, 49.5, 100)).toBe("F");
    expect(letterFor(SCALE, 100, 49)).toBe("F");
  });
});

describe("createForecastApi", () => {
  it("asks for my forecast in a term", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response("{}", { headers: { "content-type": "application/json" } }),
    );
    await createForecastApi(
      createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
    ).mine("t1");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://api.test/students/me/forecast?term_id=t1",
    );
  });
});
