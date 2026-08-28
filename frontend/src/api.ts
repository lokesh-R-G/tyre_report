import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:3001/api/transaction-intelligence'
});

export const getVehicles = async () => {
  const res = await api.get('/vehicles');
  return res.data;
};

export const getTimeline = async (vehicleId: string) => {
  const res = await api.get(`/vehicles/${vehicleId}/timeline`);
  return res.data;
};

export const getTransaction = async (transactionId: string, type: string, vehicleId?: string) => {
  const url = vehicleId ? `/transactions/${transactionId}?type=${type}&vehicleId=${vehicleId}` : `/transactions/${transactionId}?type=${type}`;
  const res = await api.get(url);
  return res.data;
};

export const searchTyres = async (q: string) => {
  const res = await api.get(`/tyres/search?q=${encodeURIComponent(q)}`);
  return res.data;
};

export const getTyreTimeline = async (tyreId: string) => {
  const res = await api.get(`/tyres/${tyreId}/timeline`);
  return res.data;
};
