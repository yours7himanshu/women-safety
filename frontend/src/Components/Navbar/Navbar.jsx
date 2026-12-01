import { useEffect } from "react";
import { useState } from "react";
import { getSession, request, serializeSessionChange } from "../../api";
import { Link } from "react-router-dom";

function Navbar() {
  const [isActive, setIsActive] = useState("Shop");
  const [isLogin, setIsLogin] = useState(false);
  const [openMenu, setIsOpenMenu] = useState(false);
  const [username, setUsername] = useState("");

  const [sessionError, setSessionError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let mounted = true;
    try {
      for (const key of ['accessToken', 'isLogin', 'username', 'user']) localStorage.removeItem(key);
    } catch {
      // Cookie sessions still work if browser storage is blocked.
    }
    getSession().then((user) => {
      if (!mounted) return;
      setIsLogin(Boolean(user));
      setUsername(user?.username || '');
    }).catch(() => {
      if (mounted) setSessionError('Account status unavailable. Reload to retry.');
    });
    return () => { mounted = false; };
  }, []);

  async function handleLogout() {
    setSigningOut(true);
    setSessionError('');
    try {
      await serializeSessionChange(() => request('/api/v1/u/logout', { method: 'DELETE' }));
      window.location.assign('/');
    } catch {
      setSessionError('Sign-out could not be confirmed. Try again.');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="flex justify-between  items-center p-4 shadow-md h-16 w-full bg-pink-600 fixed z-90">
      <div className="flex items-center gap-2">
        {sessionError && <p role="status" className="absolute top-16 left-0 bg-white px-4 py-2 text-red-900">{sessionError}</p>}
        <p className="text-white text-2xl md:text-4xl font-bold">ProtectHerZone</p>
      </div>
      <div className="md:hidden flex flex-col cursor-pointer" onClick={() => setIsOpenMenu((prev) => !prev)}>
        <div className={`w-6 h-1 bg-white my-1 ml-20 transition-transform ${openMenu ? "transform rotate-45 translate-y-2" : ""}`}></div>
        <div className={`w-6 h-1 bg-white my-1 ml-20 transition-opacity ${openMenu ? "opacity-0" : ""}`}></div>
        <div className={`w-6 h-1 bg-white my-1 ml-20 transition-transform ${openMenu ? "transform -rotate-45 -translate-y-2" : ""}`}></div>
      </div>
      <ul className={`md:flex items-center justify-center gap-8 ml-16 text-white text-lg font-medium ${openMenu ? "flex flex-col absolute top-16 left-0 w-full bg-pink-600 shadow-lg p-4" : "hidden"}`}>
        {isLogin ? (
          <>
            <li onClick={() => { setIsActive("shop"); setIsOpenMenu(false); }} className="cursor-pointer">
              <Link to="/shop" className="no-underline text-white">Home</Link>
              {isActive === "shop" && <hr className="border-none w-4/5 h-1 rounded-full bg-white" />}
            </li>
            <li onClick={() => { setIsActive("Contact"); setIsOpenMenu(false); }} className="cursor-pointer">
              <Link to="/contact" className="no-underline text-white">Contact Us</Link>
              {isActive === "Contact" && <hr className="border-none w-4/5 h-1 rounded-full bg-white" />}
            </li>
            <li onClick={() => { setIsActive("About"); setIsOpenMenu(false); }} className="cursor-pointer">
              <Link to="/about" className="no-underline text-white">About</Link>
              {isActive === "About" && <hr className="border-none w-4/5 h-1 rounded-full bg-white" />}
            </li>
            <li onClick={() => { setIsActive("Services"); setIsOpenMenu(false); }} className="cursor-pointer">
              <Link to="/services" className="no-underline text-white">Services</Link>
              {isActive === "Services" && <hr className="border-none w-4/5 h-1 rounded-full bg-white" />}
            </li>
          </>
        ) : null}
      </ul>
      <div className="flex items-center gap-12">
        {!isLogin ? (
          <Link to="/login">
            <button className="w-32 h-12 outline-none border-none rounded-lg text-pink-600 bg-white text-lg font-medium cursor-pointer">Login</button>
          </Link>
        ) : (
          <>
            <h5 className="text-white max-md:hidden">{username}</h5>
            <button onClick={handleLogout} disabled={signingOut} className="w-32 h-12 outline-none border-none rounded-lg text-pink-600 bg-white text-lg font-medium cursor-pointer">Logout</button>
          </>
        )}
      </div>
    </div>
  );
}

export default Navbar;