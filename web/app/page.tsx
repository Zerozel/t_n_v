import Link from 'next/link';
import Featured from './featured';
export default function Home() {
  return (<>
    <header className="hero"><h1>Find your room. Find who can help.</h1><p>Student rooms and local services in one place. Every house is approved by our team before it is listed.</p></header>
    <div className="doors">
      <Link href="/rooms" className="door rooms"><h2>Find a room</h2><p>See prices, photos and charges before you pay.</p></Link>
      <Link href="/services" className="door services"><h2>Find a service</h2><p>Laundry, repairs, food, tutoring and more from approved providers.</p></Link>
    </div>
    <Link href="/rewards" className="tag"><strong>Earn Rewards: Help Us Discover More Lodges!</strong></Link>
    <Featured />
    <h2>Booking a room</h2>
    <ol><li>Choose a room, and ask to visit it if you want to see it first.</li>
      <li>Enter your agent’s ID if an agent helped you.</li>
      <li>Pay in full to secure the room. You can pay in parts over 14 days, but the room is not reserved until you finish.</li></ol>
    <h2>Work with us</h2>
    <section className="tag"><p>Offer a service to students. Payment is agreed directly between you and your customer.</p><Link href="/provider">Offer a service</Link></section>
    <section className="tag"><p>Have rooms to let?</p><Link href="/landlord">Landlord area</Link></section>
    <section className="tag"><p>Help students find rooms and earn a fee.</p><Link href="/signup">Register as an agent</Link></section>
  </>);
}
