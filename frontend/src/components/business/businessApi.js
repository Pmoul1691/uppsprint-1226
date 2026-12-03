const API_URL = process.env.REACT_APP_BACKEND_URL || "";

export const authHeaders = () => {
  const token = localStorage.getItem("ultradia-token");
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

export async function businessRequest(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    ...options,
    headers: { ...authHeaders(), ...(options.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.detail || body.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

export const getSetup = () => businessRequest("/api/business/setup");
export const saveSetup = (payload) => businessRequest("/api/business/setup", {
  method: "PUT",
  body: JSON.stringify(payload),
});
export const completeSetup = () => businessRequest("/api/business/setup/complete", { method: "POST" });
export const getDashboard = () => businessRequest("/api/business/dashboard");
