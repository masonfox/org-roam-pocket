/** A PNG imported by Vite is its (hashed) URL. */
declare module '*.png' {
  const url: string;
  export default url;
}
