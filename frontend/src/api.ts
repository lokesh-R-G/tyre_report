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

export const getTransaction = async (transactionId: string, type: string) => {
  const res = await api.get(`/transactions/${transactionId}?type=${type}`);
  return res.data;
};
