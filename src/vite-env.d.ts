/// <reference types="vite/client" />

declare module 'virtual:firebase-config' {
  const config: {
    apiKey?: string;
    authDomain?: string;
    projectId?: string;
    storageBucket?: string;
    messagingSenderId?: string;
    appId?: string;
    firestoreDatabaseId?: string;
  };
  export default config;
}
