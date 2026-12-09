/*
 * RubbleEar - Arduino UNO Q 4-Microphone Acoustic Array Firmware
 *
 * Hardware Connections:
 *   M1 (Top-Left  / NW) -> A0
 *   M2 (Top-Right / NE) -> A1
 *   M3 (Bot-Left  / SW) -> A2
 *   M4 (Bot-Right / SE) -> A3
 *   Common GND & regulated 3.3V supply from external DC-DC buck converter.
 *   IMPORTANT: Power Arduino UNO Q through its supported power input (USB/VIN),
 *              NOT via its 3.3V rail.
 *
 * Output: 115200 baud JSON at ~20 Hz for Web Serial / WebSocket bridge:
 *   {"timestamp":12345,"M1":142,"M2":118,"M3":95,"M4":104,"onsetUs":{"M1":0,"M2":420,"M3":890,"M4":1120}}
 */

const uint8_t MIC_PINS[4] = { A0, A1, A2, A3 };
const unsigned long WINDOW_MS = 50; // 20 Hz frame rate
const int ONSET_DELTA_THRESHOLD = 32;

float baseline[4] = { 512.0, 512.0, 512.0, 512.0 };

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 2000) {
    // Wait briefly for USB Serial
  }

  // Warm up rolling baseline for each channel
  for (int s = 0; s < 50; s++) {
    for (int i = 0; i < 4; i++) {
      int v = analogRead(MIC_PINS[i]);
      baseline[i] = baseline[i] * 0.9f + v * 0.1f;
    }
    delay(2);
  }
}

void loop() {
  unsigned long startMs = millis();
  unsigned long startUs = micros();

  int minVal[4] = { 1023, 1023, 1023, 1023 };
  int maxVal[4] = { 0, 0, 0, 0 };
  long onsetUs[4] = { -1, -1, -1, -1 };

  // Sample peak-to-peak acoustic envelope over WINDOW_MS
  while (millis() - startMs < WINDOW_MS) {
    unsigned long nowUs = micros() - startUs;
    for (int i = 0; i < 4; i++) {
      int raw = analogRead(MIC_PINS[i]);
      if (raw < minVal[i]) minVal[i] = raw;
      if (raw > maxVal[i]) maxVal[i] = raw;

      int dev = abs(raw - (int)baseline[i]);
      if (onsetUs[i] < 0 && dev > ONSET_DELTA_THRESHOLD) {
        onsetUs[i] = (long)nowUs;
      }
      // Slowly track DC bias/baseline
      baseline[i] = baseline[i] * 0.995f + raw * 0.005f;
    }
  }

  // Peak-to-peak amplitude per channel (0..1023)
  int amp[4];
  for (int i = 0; i < 4; i++) {
    amp[i] = maxVal[i] - minVal[i];
  }

  // Stream validated JSON line
  Serial.print("{\"timestamp\":");
  Serial.print(millis());
  Serial.print(",\"M1\":"); Serial.print(amp[0]);
  Serial.print(",\"M2\":"); Serial.print(amp[1]);
  Serial.print(",\"M3\":"); Serial.print(amp[2]);
  Serial.print(",\"M4\":"); Serial.print(amp[3]);
  Serial.print(",\"onsetUs\":{");
  bool first = true;
  const char* names[4] = { "M1", "M2", "M3", "M4" };
  for (int i = 0; i < 4; i++) {
    if (onsetUs[i] >= 0) {
      if (!first) Serial.print(",");
      Serial.print("\""); Serial.print(names[i]); Serial.print("\":");
      Serial.print(onsetUs[i]);
      first = false;
    }
  }
  Serial.println("}}");
}
