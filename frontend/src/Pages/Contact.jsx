function Contact() {
  return (
    <div className="min-h-screen bg-gray-100 pt-20">
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-2xl mx-auto">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-gray-800 mb-4">Contact Us</h1>
            <p className="text-gray-600">We'd love to hear from you! Send us a message and we'll respond as soon as possible.</p>
          </div>

          {/* Contact Form Card */}
          <div className="bg-white rounded-lg shadow-md p-8">
            <p>Online messages are unavailable. For an emergency in India, <a className="underline" href="tel:112">call 112</a>.</p>
          </div>


        </div>
      </div>
    </div>
  );
}

export default Contact;
