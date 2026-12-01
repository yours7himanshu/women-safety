import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import Navbar from "./Components/Navbar/Navbar";
import ScrollToTop from "./Components/ScrollToTop/ScrollToTop";
import Shop from "./Pages/Shop";
import SelfDefense from "./Pages/SelfDefence";
import LoginSignUp from "./Pages/LoginSignUp";
import NewsLetter from "./Components/NewsLetter/NewsLetter";
import UserLocation from "./Pages/UserLocation";
import Footer from "./Components/Footer/Footer";
import SignUp from "./Pages/SignUp";
import Community from "./Components/Community/Community";

import Contact from "./Pages/Contact";
import Services from "./Pages/Services";
import About from "./Pages/About";

import PoliceStation from "./Pages/PoliceStation";
import Emergency from "./Components/EmergencyButton/Emergency";
import Donation from "./Pages/Donation";
import FamilyContactForm from "./Pages/FamilyContactForm";
import DetailDisplay from "./Pages/DetailDisplay";
import Message from "./Components/Message Sent/Message";
import InviteResponse from "./Pages/InviteResponse";
import RecipientAck from "./Pages/RecipientAck";
import JourneyCheckIn from "./Pages/JourneyCheckIn";



const SafetyGuide = lazy(() => import("./Pages/SafetyGuide"));

function App() {
  return (
    <>
      <Navbar />
      <ScrollToTop />
      <Routes>
    
        <Route path="/" element={<Shop />} />
        <Route path="/login" element={<LoginSignUp />} />
        <Route path="/signUp" element={<SignUp />} />
        <Route path="/shop" element={<Shop />} />
       
        <Route path="/submit-newsletter" element={<NewsLetter />} />
        
        <Route path="/contact" element={<Contact />} />
        <Route path="/services" element={<Services/>} />
        <Route path="/about" element={<About />} />
        <Route path="/community" element={<Community />} />
        
        <Route path="/userLocation" element = {<UserLocation/>}/>
        <Route path="/policeStation" element = {<PoliceStation/>}/>
        <Route path="/emergency" element = {<Emergency/>}/>
        <Route path="/selfDefence" element = {<SelfDefense/>}/>
        <Route path="/donation" element = {<Donation/>}/>
        <Route path="/familyDetails" element = {<FamilyContactForm/>}/>
        <Route path="/detailDisplay" element = {<DetailDisplay/>}/>
        <Route path="/message" element = {<Message/>}/>
        <Route path="/invite" element = {<InviteResponse/>}/>
        <Route path="/invite/:token" element = {<InviteResponse/>}/>
        <Route path="/ack/:token" element = {<RecipientAck/>}/>
        <Route path="/safety-guide" element={<Suspense fallback={<main className="px-5 pt-24"><a href="tel:112">Call 112</a></main>}><SafetyGuide /></Suspense>} />
        <Route path="/journeys" element = {<JourneyCheckIn/>}/>









      
     
      </Routes>
      <Footer />
    </>
  );
}

export default App;
