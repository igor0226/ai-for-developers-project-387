const checks = [
  {
    label: "frontend",
    url: `http://127.0.0.1:${process.env.FRONTEND_PORT ?? 5173}/`,
    validate: async (response, body) => {
      if (!response.ok || !body.includes('<div id="root">')) {
        throw new Error(`unexpected frontend response (${response.status})`);
      }
    },
  },
  {
    label: "backend health endpoint",
    url: `http://127.0.0.1:${process.env.BACKEND_PORT ?? 8081}/health`,
    validate: async (response, body) => {
      const payload = JSON.parse(body);
      if (!response.ok || payload.status !== "ok") {
        throw new Error(`unexpected backend response (${response.status})`);
      }
    },
  },
];

for (const check of checks) {
  const response = await fetch(check.url);
  const body = await response.text();
  await check.validate(response, body);
  console.log(`Smoke test passed: ${check.label}`);
}
