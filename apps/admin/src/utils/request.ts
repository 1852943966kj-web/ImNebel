import axios, { AxiosResponse, AxiosRequestConfig } from 'axios';
import { message } from 'ant-design-vue';
import router from '../router';

const instance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE || 'http://localhost:3000',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// 请求拦截器: 附加 Authorization 头
instance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('accessToken');
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

// 响应拦截器: 解包统一响应 {code, message, data}
instance.interceptors.response.use(
  (response: AxiosResponse) => {
    const { code, message: msg, data } = response.data;

    // code === 0 表示成功，直接返回 data
    if (code === 0) {
      return data;
    }

    // code === 401 未授权，清除 token 跳转登录
    if (code === 401) {
      localStorage.removeItem('accessToken');
      router.push('/login');
      message.error(msg || '登录已过期，请重新登录');
      return Promise.reject(new Error(msg || '未授权'));
    }

    // 其他错误码，显示错误信息
    message.error(msg || '请求失败');
    return Promise.reject(new Error(msg || '请求失败'));
  },
  (error) => {
    if (error.response) {
      const { status, data } = error.response;
      if (status === 401) {
        localStorage.removeItem('accessToken');
        router.push('/login');
        message.error('登录已过期，请重新登录');
      } else {
        message.error(data?.message || `请求错误 (${status})`);
      }
    } else if (error.request) {
      message.error('网络错误，无法连接到服务器');
    } else {
      message.error(error.message || '未知错误');
    }
    return Promise.reject(error);
  },
);

/**
 * 封装 GET 请求
 */
export function get<T>(url: string, params?: Record<string, unknown>, config?: AxiosRequestConfig): Promise<T> {
  return instance.get(url, { params, ...config });
}

/**
 * 封装 POST 请求
 */
export function post<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return instance.post(url, data, config);
}

/**
 * 封装 PUT 请求
 */
export function put<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return instance.put(url, data, config);
}

/**
 * 封装 PATCH 请求
 */
export function patch<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return instance.patch(url, data, config);
}

/**
 * 封装 DELETE 请求
 */
export function del<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return instance.delete(url, config);
}

export default instance;
