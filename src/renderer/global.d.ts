import { OpenShelfApi } from '../shared/types';

declare global {
  interface Window {
    openshelf: OpenShelfApi;
  }
}

export {};
